using System.Globalization;
using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static class PoaEjecucionEndpoints
{
    private sealed record AvanceInput(Guid ActividadId, DateOnly Periodo, decimal Valor, string? Resultado, string? Desviacion, string? Consecuencia, string? AccionCorrectiva);
    private sealed record EvidenciaInput(Guid EjecucionId, string? Tipo, string? Referencia, byte[]? Archivo=null);
    private sealed record DecisionInput(string? Estado, string? Observacion);
    private sealed record RegularizacionInput(Guid CierreId, Guid EvidenciaId, DateOnly PeriodoResolucion, string? Decision, string? Motivo);
    private sealed record CierreActividad(decimal? Programado, decimal Verificado, long Pendientes);

    public static void MapPoaEjecucion(this RouteGroupBuilder api)
    {
        var poas = api.MapGroup("/poas/{id:guid}/ejecucion");
        poas.MapGet("", ListAsync);
        poas.MapGet("/saldo", async (Guid id, Guid actividadId, DateOnly periodo, SesionInstitucional s, CancellationToken ct) => {
            await using var cmd=s.CreateCommand("SELECT programado,reconocido,reservado,disponible FROM sisplan.poa_saldo_mes WHERE poa_id=@id AND actividad_id=@actividad AND periodo=@periodo");
            cmd.Parameters.AddWithValue("id",id); cmd.Parameters.AddWithValue("actividad",actividadId); cmd.Parameters.AddWithValue("periodo",periodo);
            await using var r=await cmd.ExecuteReaderAsync(ct);
            return await r.ReadAsync(ct) ? Results.Ok(new {programado=r.GetDecimal(0),reconocido=r.GetDecimal(1),reservado=r.GetDecimal(2),disponible=r.GetDecimal(3)}) : Results.NotFound();
        });
        poas.MapPost("/avances", DeclareAsync).RequireAuthorization("RegistrarEjecucion").WithMetadata(new PermiteInvolucrado());
        poas.MapPost("/evidencias", AddEvidenceAsync).WithMetadata(LimiteCarga.Adjunto).RequireAuthorization("RegistrarEjecucion").WithMetadata(new PermiteInvolucrado());
        poas.MapGet("/evidencias/{evidencia:guid}/archivo", DescargarArchivo);
        poas.MapPost("/evidencias/{evidenciaId:guid}/revision", ReviewEvidenceAsync).RequireAuthorization("RevisarEvidencia");
        poas.MapGet("/cierre-anual", async (Guid id,SesionInstitucional s,CancellationToken ct)=>{
            await using var cmd=s.CreateCommand("SELECT resultado::text FROM sisplan.anual_por_ambito WHERE poa_id=@id");cmd.Parameters.AddWithValue("id",id);
            return await cmd.ExecuteScalarAsync(ct) is string json ? Results.Content(json,"application/json") : Results.NoContent();
        });
        poas.MapPost("/cierre-anual", ConsolidarAnual).RequireAuthorization("CerrarPoa");
        poas.MapPost("/cierres", CloseAsync).RequireAuthorization("CerrarPoa");
        poas.MapPost("/regularizaciones", RegularizeAsync).RequireAuthorization("CerrarPoa");
    }

    private static async Task<IResult> ListAsync(Guid id, SesionInstitucional session, CancellationToken ct)
    {
        const string sql = """
            SELECT e.id,e.actividad_id,e.periodo,e.valor,e.resultado,e.desviacion,e.registrada_en,e.emisor,e.sujeto,
                   COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,
                       'tipoOriginal',v.tipo,'referenciaOriginal',v.referencia,
                       'tipo',COALESCE((SELECT h.valor FROM sisplan.poa_correccion_evidencia h WHERE h.evidencia_id=v.id AND h.paso=4 AND h.campo='tipo' AND EXISTS(SELECT FROM sisplan.poa_correccion_evidencia fin WHERE fin.expediente=h.expediente AND fin.paso=5 AND fin.accion='validar') ORDER BY h.fecha DESC LIMIT 1),v.tipo),'referencia',COALESCE((SELECT h.valor FROM sisplan.poa_correccion_evidencia h WHERE h.evidencia_id=v.id AND h.paso=4 AND h.campo='referencia' AND EXISTS(SELECT FROM sisplan.poa_correccion_evidencia fin WHERE fin.expediente=h.expediente AND fin.paso=5 AND fin.accion='validar') ORDER BY h.fecha DESC LIMIT 1),v.referencia),'autorSujeto',v.autor_sujeto,'autorEmisor',v.autor_emisor,'estado',COALESCE((SELECT r.estado FROM sisplan.poa_revision_efectiva r WHERE r.evidencia_id=v.id ORDER BY r.registrada_en DESC,r.id DESC LIMIT 1),v.estado),'observacion',COALESCE((SELECT r.observacion FROM sisplan.poa_revision_efectiva r WHERE r.evidencia_id=v.id ORDER BY r.registrada_en DESC,r.id DESC LIMIT 1),v.observacion),'registradaEn',v.registrada_en,
                     'tieneArchivo',EXISTS(SELECT FROM sisplan.poa_archivo_evidencia f WHERE f.evidencia_id=v.id),'revisiones',COALESCE((SELECT jsonb_agg(jsonb_build_object('estado',h.estado,'observacion',h.observacion,'emisor',h.emisor,'sujeto',h.sujeto,'registradaEn',h.registrada_en) ORDER BY h.registrada_en,h.id) FROM sisplan.poa_revision_efectiva h WHERE h.evidencia_id=v.id),'[]'::jsonb))) FILTER (WHERE v.id IS NOT NULL),'[]'::jsonb)
                   ,e.poa_version_id,e.producto_version_id,e.consecuencia,e.accion_correctiva,e.meta_al_declarar,
                   (SELECT a->>'regla' FROM sisplan.poa_producto_version pv CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
                    WHERE pv.id=e.producto_version_id AND a->>'id'=e.actividad_id::text)
            FROM sisplan.poa_ejecucion e LEFT JOIN sisplan.poa_evidencia v ON v.ejecucion_id=e.id
            WHERE e.poa_id=@id GROUP BY e.id ORDER BY e.periodo,e.registrada_en;
            SELECT id,periodo,resultado,registrado_en FROM sisplan.cierre_por_ambito WHERE poa_id=@id ORDER BY periodo;
            SELECT r.id,r.cierre_id,r.evidencia_id,r.periodo_resolucion,r.decision,r.motivo,r.registrada_en,
                   e.periodo,CASE WHEN d IS NOT NULL AND r.decision='validada' AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(d->'evidencias') i(eid) WHERE NOT EXISTS(SELECT FROM sisplan.poa_regularizacion otra WHERE otra.cierre_id=c.id AND otra.evidencia_id=i.eid::uuid AND otra.decision='validada' AND (otra.registrada_en,otra.id)<=(r.registrada_en,r.id))) THEN e.valor ELSE 0 END, c.periodo,r.emisor,r.sujeto,(a->>'verificado')::numeric,e.actividad_id
            FROM sisplan.poa_regularizacion r
            JOIN sisplan.cierre_por_ambito c ON c.id=r.cierre_id
            JOIN sisplan.poa_evidencia v ON v.id=r.evidencia_id
            JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id
            LEFT JOIN LATERAL jsonb_array_elements(c.resultado->'actividades') a ON a->>'actividadId'=e.actividad_id::text
            LEFT JOIN LATERAL jsonb_array_elements(a->'detallePendiente') d ON d->>'ejecucionId'=e.id::text
            WHERE c.poa_id=@id ORDER BY r.registrada_en,r.id;
            """;
        await using var command = new NpgsqlCommand(sql, session.Conexion);
        command.Parameters.AddWithValue("id", id);
        var avances = new List<object>();
        var cierres = new List<object>();
        var regularizaciones = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            avances.Add(new { id=reader.GetGuid(0), actividadId=reader.GetGuid(1), periodo=reader.GetFieldValue<DateOnly>(2), valor=reader.GetDecimal(3), resultado=reader.GetString(4), desviacion=reader.IsDBNull(5)?null:reader.GetString(5), registradaEn=reader.GetDateTime(6), emisor=reader.GetString(7), sujeto=reader.GetString(8), evidencias=JsonDocument.Parse(reader.GetString(9)).RootElement.Clone(), poaVersionId=reader.IsDBNull(10)?(Guid?)null:reader.GetGuid(10), productoVersionId=reader.IsDBNull(11)?(Guid?)null:reader.GetGuid(11), consecuencia=reader.IsDBNull(12)?null:reader.GetString(12), accionCorrectiva=reader.IsDBNull(13)?null:reader.GetString(13), metaAlDeclarar=reader.IsDBNull(14)?(decimal?)null:reader.GetDecimal(14), regla=reader.IsDBNull(15)?null:reader.GetString(15) });
        await reader.NextResultAsync(ct);
        while (await reader.ReadAsync(ct)) cierres.Add(new { id=reader.GetGuid(0), periodo=reader.GetFieldValue<DateOnly>(1), resultado=JsonDocument.Parse(reader.GetString(2)).RootElement.Clone(), registradoEn=reader.GetDateTime(3) });
        await reader.NextResultAsync(ct);
        var acreditado=new Dictionary<(Guid,Guid),decimal>();
        while (await reader.ReadAsync(ct)) {var clave=(reader.GetGuid(1),reader.GetGuid(13));var diferencia=reader.GetDecimal(8);var total=acreditado.GetValueOrDefault(clave)+diferencia;acreditado[clave]=total; regularizaciones.Add(new { id=reader.GetGuid(0), cierreId=reader.GetGuid(1), evidenciaId=reader.GetGuid(2), periodoResolucion=reader.GetFieldValue<DateOnly>(3), decision=reader.GetString(4), motivo=reader.GetString(5), registradaEn=reader.GetDateTime(6), periodoOrigen=reader.GetFieldValue<DateOnly>(7), diferenciaValor=reader.GetString(4)=="validada"?reader.GetDecimal(8):0m, periodoCierre=reader.GetFieldValue<DateOnly>(9),emisor=reader.GetString(10),sujeto=reader.GetString(11),verificadoOriginal=reader.GetDecimal(12),verificadoRegularizado=reader.GetDecimal(12)+total });}
        return Results.Ok(new { avances, cierres, regularizaciones });
    }

    // Antes de consultar el corte, serializar declaraciones, evidencias y cierre del mismo POA.
    private static async Task BloquearEjecucion(Guid id, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@id::text, 0))", tx.Connection, tx);
        cmd.Parameters.AddWithValue("id",id);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task<IResult> DeclareAsync(Guid id, AvanceInput input, SesionInstitucional session, CancellationToken ct)
    {
        var role = session.Activa!.Rol;
        if (role is not ("Involucrado" or "ResponsableArea" or "AnalistaPlanificacion" or "Planificador")) return Denied();
        if (input.Valor < 0 || string.IsNullOrWhiteSpace(input.Resultado) || input.Periodo.Day != 1 || new[]{input.Resultado,input.Desviacion,input.Consecuencia,input.AccionCorrectiva}.Any(s=>s?.Length>2000 || s?.Contains('\0')==true)) return Invalid("Revisa período, valor y descripción del avance.");
        const string sql = """
            INSERT INTO sisplan.poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado,desviacion,poa_version_id,producto_version_id,consecuencia,accion_correctiva,meta_al_declarar)
            SELECT @eid,p.id,a.id,@periodo,@valor,@resultado,@desviacion,oficial.poa_version,oficial.producto_version,@consecuencia,@accion,oficial.meta
            FROM sisplan.poa p JOIN sisplan.poa_actividad a ON a.poa_id=p.id AND a.id=@actividad
            CROSS JOIN LATERAL (
                SELECT ov.id poa_version,pv.id producto_version,(item.actividad->'meses'->>(extract(month FROM @periodo::date)::int-1))::numeric meta FROM sisplan.poa_version_oficial ov
                CROSS JOIN LATERAL unnest(ov.composiciones) co(composicion_id)
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=co.composicion_id AND cp.institucion_id=ov.institucion_id
                JOIN sisplan.poa_producto_version pv ON pv.id=cp.version_id AND pv.institucion_id=cp.institucion_id
                CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') item(actividad)
                WHERE ov.poa_id=p.id AND ov.numero=(SELECT max(v.numero) FROM sisplan.poa_version_oficial v WHERE v.poa_id=p.id)
                  AND item.actividad->>'id'=a.id::text
              ) oficial
            WHERE p.id=@id AND p.estado IN ('publicado','en_ejecucion') AND p.anio=EXTRACT(YEAR FROM @periodo)::int
              AND sisplan.ventana_abierta(@periodo,false)
              AND NOT EXISTS (SELECT FROM sisplan.cierre_por_ambito c WHERE c.poa_id=p.id AND c.periodo=date_trunc('quarter',@periodo::date)::date)
              AND CASE WHEN @role='Involucrado' THEN EXISTS (SELECT FROM sisplan.participacion_vigente x
                WHERE x.actividad_id=a.id AND x.version_id=oficial.producto_version AND x.avanzar)
              ELSE (a.responsable_emisor=current_setting('sisplan.emisor') AND a.responsable_sujeto=current_setting('sisplan.sujeto') OR @role IN ('AnalistaPlanificacion','Planificador')) END
            RETURNING id,registrada_en;
            """;
        await using var tx=await session.Conexion.BeginTransactionAsync(ct);
        await BloquearEjecucion(id, tx, ct);
        await using var command = new NpgsqlCommand(sql, session.Conexion, tx);
        command.Parameters.AddWithValue("eid", Guid.NewGuid()); command.Parameters.AddWithValue("id", id); command.Parameters.AddWithValue("actividad", input.ActividadId);
        command.Parameters.AddWithValue("periodo", input.Periodo); command.Parameters.AddWithValue("valor", input.Valor); command.Parameters.AddWithValue("resultado", input.Resultado.Trim());
        command.Parameters.AddWithValue("desviacion", (object?)input.Desviacion?.Trim() ?? DBNull.Value); command.Parameters.AddWithValue("role", role);
        command.Parameters.AddWithValue("consecuencia", (object?)input.Consecuencia?.Trim() ?? DBNull.Value);command.Parameters.AddWithValue("accion", (object?)input.AccionCorrectiva?.Trim() ?? DBNull.Value);
        try { await using var reader=await command.ExecuteReaderAsync(ct); if(!await reader.ReadAsync(ct)) return Results.NotFound();
            var resultado = new { id=reader.GetGuid(0), registradaEn=reader.GetDateTime(1) };
            await reader.CloseAsync(); await tx.CommitAsync(ct);
            return Results.Created($"/api/v1/poas/{id}/ejecucion", resultado); }
        catch(PostgresException ex) when(ex.SqlState==PostgresErrorCodes.UniqueViolation) { return Results.Problem(statusCode:409,title:"Ya existe una declaración para esa actividad y período."); }
        catch(PostgresException ex) when(ex.ConstraintName=="avance_parcial_con_motivo") { return Results.Problem(statusCode:422,title:"Explica por qué el avance es inferior a la meta del mes."); }
    }

    private static async Task<IResult> AddEvidenceAsync(Guid id, EvidenciaInput input, SesionInstitucional session, CancellationToken ct)
    {
        var type=input.Tipo?.Trim().ToLowerInvariant(); var reference=input.Referencia?.Trim();
        if(input.Archivo is {Length:0 or > LimiteCarga.MaxAdjunto} || (input.Archivo is not null && type=="url"))return Invalid("El archivo debe contener entre 1 byte y 5 MiB; una URL no admite adjunto.");
        if(type is not ("pdf" or "excel" or "imagen" or "acta" or "contrato" or "url") || string.IsNullOrWhiteSpace(reference) || reference.Length>2048 || reference.Contains('\0')) return Invalid("Tipo o referencia de evidencia inválidos.");
        const string sql="""
            INSERT INTO sisplan.poa_evidencia(id,institucion_id,ejecucion_id,version,tipo,referencia)
            SELECT @eid,sisplan.institucion_actual(),e.id,COALESCE((SELECT max(v.version)+1 FROM sisplan.poa_evidencia v WHERE v.ejecucion_id=e.id),1),@tipo,@ref
            FROM sisplan.poa_ejecucion e JOIN sisplan.poa_actividad a ON a.id=e.actividad_id
            WHERE e.id=@execution AND e.poa_id=@id AND e.emisor=current_setting('sisplan.emisor') AND e.sujeto=current_setting('sisplan.sujeto')
              AND sisplan.ventana_abierta(e.periodo,false)
              AND NOT EXISTS(SELECT FROM sisplan.poa_cierre c WHERE c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date)
              AND CASE WHEN sisplan.rol_modulo('poa')='Involucrado' THEN EXISTS (SELECT FROM sisplan.participacion_vigente x
                 WHERE x.actividad_id=e.actividad_id AND x.version_id=e.producto_version_id AND x.evidenciar)
              ELSE a.responsable_emisor=current_setting('sisplan.emisor') AND a.responsable_sujeto=current_setting('sisplan.sujeto') END
            RETURNING id,version,registrada_en;
            """;
        await using var tx=await session.Conexion.BeginTransactionAsync(ct);
        await BloquearEjecucion(id, tx, ct);
        await using var command=new NpgsqlCommand(sql,session.Conexion,tx); var evidencia=Guid.NewGuid();command.Parameters.AddWithValue("eid",evidencia);command.Parameters.AddWithValue("id",id);command.Parameters.AddWithValue("execution",input.EjecucionId);command.Parameters.AddWithValue("tipo",type);command.Parameters.AddWithValue("ref",reference);
        try {
            await using var reader=await command.ExecuteReaderAsync(ct); if(!await reader.ReadAsync(ct))return Results.NotFound();var version=reader.GetInt32(1);var registradaEn=reader.GetDateTime(2);await reader.CloseAsync();
            if(input.Archivo is not null){command.CommandText="INSERT INTO sisplan.poa_archivo_evidencia(evidencia_id,contenido) VALUES(@eid,@datos)";command.Parameters.AddWithValue("datos",input.Archivo);await command.ExecuteNonQueryAsync(ct);}
            await tx.CommitAsync(ct);return Results.Created($"/api/v1/poas/{id}/ejecucion",new{id=evidencia,version,registradaEn});
        } catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Conflict();}
    }

    private static async Task<IResult> DescargarArchivo(Guid id,Guid evidencia,HttpResponse response,SesionInstitucional session,CancellationToken ct){
        await using var cmd=session.CreateCommand("SELECT f.contenido FROM sisplan.poa_archivo_evidencia f JOIN sisplan.poa_evidencia v ON v.id=f.evidencia_id JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id WHERE e.poa_id=@id AND v.id=@ev");
        cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("ev",evidencia);if(await cmd.ExecuteScalarAsync(ct) is not byte[] datos)return Results.NotFound();
        response.Headers.CacheControl="private, no-store";response.Headers.XContentTypeOptions="nosniff";
        return Results.File(datos,"application/octet-stream",$"evidencia-{evidencia}.bin");
    }

    private static async Task<IResult> ReviewEvidenceAsync(Guid id, Guid evidenciaId, DecisionInput input, SesionInstitucional session, CancellationToken ct)
    {
        if(input.Estado is not ("observada" or "validada") || input.Estado=="observada" && string.IsNullOrWhiteSpace(input.Observacion) || input.Observacion?.Length>1000)return Invalid("Indica una decisión válida y motivo al observar.");
        const string sql="""
            INSERT INTO sisplan.poa_evidencia_revision(id,evidencia_id,estado,observacion)
            SELECT @rid,v.id,@state,@note FROM sisplan.poa_evidencia v
            JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id
            WHERE v.id=@evidence AND e.poa_id=@id
              AND NOT EXISTS(SELECT FROM sisplan.poa_cierre c WHERE c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date)
              AND NOT EXISTS(SELECT FROM sisplan.poa_correccion_abierta h WHERE h.evidencia_id=v.id)
            RETURNING id,registrada_en
            """;
        await using var tx=await session.Conexion.BeginTransactionAsync(ct);
        await BloquearEjecucion(id, tx, ct);
        await using var command=new NpgsqlCommand(sql,session.Conexion,tx);command.Parameters.AddWithValue("rid",Guid.NewGuid());command.Parameters.AddWithValue("state",input.Estado);command.Parameters.AddWithValue("note",(object?)input.Observacion?.Trim()??DBNull.Value);command.Parameters.AddWithValue("evidence",evidenciaId);command.Parameters.AddWithValue("id",id);
        await using var reader=await command.ExecuteReaderAsync(ct); if(!await reader.ReadAsync(ct))return Results.NotFound();
        var resultado=new{evidenciaId,estado=input.Estado,registradaEn=reader.GetDateTime(1)};
        await reader.CloseAsync(); await tx.CommitAsync(ct);
        return Results.Ok(resultado);
    }

    private static async Task<IResult> CloseAsync(Guid id, DateOnly? periodo, Dictionary<Guid,string?>? acciones, SesionInstitucional session, CancellationToken ct)
    {
        if(periodo is null || periodo.Value is { Year: 9999, Month: 10 } || periodo.Value.Day!=1 || periodo.Value.Month is not (1 or 4 or 7 or 10))return Invalid("El cierre debe identificar el primer día de un trimestre natural.");
        var start=periodo.Value; var end=start.AddMonths(3);
        await using var tx=await session.Conexion.BeginTransactionAsync(ct);
        await BloquearEjecucion(id, tx, ct);
        await using var plazo = session.CreateCommand("""
            SELECT date_trunc('quarter',statement_timestamp() AT TIME ZONE coalesce((
                SELECT c.zona FROM sisplan.calendario_aprobado a JOIN sisplan.calendario_trimestral c ON c.id=a.calendario_id
                WHERE a.periodo=@inicio),'UTC'))::date
            """);
        plazo.Parameters.AddWithValue("inicio",start);
        var actual=(DateOnly)(await plazo.ExecuteScalarAsync(ct))!;
        if (start>actual) return Invalid("No se puede cerrar un trimestre futuro.");
        var anticipado=start==actual;
        await using(var existente=new NpgsqlCommand("SELECT 1 FROM sisplan.poa_cierre WHERE poa_id=@id AND periodo=@periodo",session.Conexion,tx)){
            existente.Parameters.AddWithValue("id",id); existente.Parameters.AddWithValue("periodo",start);
            if(await existente.ExecuteScalarAsync(ct) is not null)return Results.Conflict(new{title="El trimestre ya tiene un cierre inmutable."});
        }
        acciones ??= [];
        if(acciones.Values.Any(a=>string.IsNullOrWhiteSpace(a)||a.Length>2000||a.Contains('\0')))return Invalid("Describe cada acción en un máximo de 2000 caracteres.");
        // Las políticas institucionales anidadas elevan el coste estimado; no compilar JIT para un solo expediente.
        await using(var settings=new NpgsqlCommand("SET LOCAL jit=off",session.Conexion,tx))await settings.ExecuteNonQueryAsync(ct);
        const string select="""
            WITH oficiales AS (
                SELECT (item->>'id')::uuid id,item->>'nombre' nombre,item->'meses' meses,item->>'regla' regla,item->>'unidad' unidad,ov.id poa_version,pv.id producto_version,ca.dependencia_id area,item->>'responsable_sujeto' responsable
                FROM sisplan.poa p JOIN sisplan.poa_version_oficial ov ON ov.poa_id=p.id
                CROSS JOIN LATERAL unnest(ov.composiciones) co(id)
                JOIN sisplan.poa_composicion_area ca ON ca.id=co.id AND ca.poa_id=p.id
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=co.id
                JOIN sisplan.poa_producto_version pv ON pv.id=cp.version_id
                CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') item
                WHERE p.id=@id AND p.anio=EXTRACT(YEAR FROM @start)::int AND p.estado IN ('publicado','en_ejecucion','cerrado')
                AND ov.numero=(SELECT max(x.numero) FROM sisplan.poa_version_oficial x WHERE x.poa_id=p.id)
            ) SELECT a.id, objetivo.programado,a.unidad,sum(e.valor),coalesce(sum(e.valor) FILTER (WHERE respaldo.aceptado),0),
                     count(e.id) FILTER (WHERE respaldo.aceptado IS NOT TRUE),a.poa_version,a.producto_version,a.regla,
                     coalesce(jsonb_agg(jsonb_build_object('ejecucionId',e.id,'periodo',e.periodo,'valor',e.valor,'evidencias',respaldo.pendientes)) FILTER(WHERE e.id IS NOT NULL AND respaldo.aceptado IS NOT TRUE),'[]'::jsonb)::text
                     ,a.nombre,a.area,a.responsable
            FROM oficiales a CROSS JOIN LATERAL (
              SELECT CASE WHEN a.regla='valor_final' THEN (array_agg(m.valor::numeric ORDER BY mes DESC))[1] ELSE sum(m.valor::numeric) END programado,
                     max(mes) ultimo FROM jsonb_array_elements_text(a.meses) WITH ORDINALITY m(valor,mes)
              WHERE valor IS NOT NULL AND mes BETWEEN EXTRACT(MONTH FROM @start)::int AND EXTRACT(MONTH FROM @start)::int+2
            ) objetivo LEFT JOIN sisplan.poa_ejecucion e ON e.actividad_id=a.id AND e.periodo>=@start AND e.periodo<@end
              AND (a.regla IS DISTINCT FROM 'valor_final' OR EXTRACT(MONTH FROM e.periodo)=objetivo.ultimo)
            LEFT JOIN LATERAL (SELECT bool_and(v.estado='validada') aceptado,jsonb_agg(v.id ORDER BY v.version) FILTER(WHERE v.estado<>'validada') pendientes FROM (SELECT v.id,v.version,coalesce((SELECT r.estado FROM sisplan.poa_revision_efectiva r WHERE r.evidencia_id=v.id ORDER BY r.registrada_en DESC,r.id DESC LIMIT 1),v.estado) estado FROM sisplan.poa_evidencia v WHERE v.ejecucion_id=e.id) v) respaldo ON TRUE
            GROUP BY a.id,a.nombre,a.area,a.responsable,objetivo.programado,a.unidad,a.poa_version,a.producto_version,a.regla ORDER BY a.id;
            """;
        var rows = new List<object>();
        var cobertura = new List<CierreActividad>();
        var rojos = new Dictionary<Guid,string>();
        await using (var command = new NpgsqlCommand(select, session.Conexion, tx)) {
            command.Parameters.AddWithValue("id", id); command.Parameters.AddWithValue("start", start); command.Parameters.AddWithValue("end", end);
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) {
                decimal? programado = reader.IsDBNull(1) ? null : reader.GetDecimal(1);
                decimal? declarado = reader.IsDBNull(3) ? null : reader.GetDecimal(3);
                var verificado = reader.GetDecimal(4);
                cobertura.Add(new(programado, verificado, reader.GetInt64(5)));
                var cumplimiento = CumplimientoPoa.Porcentaje(verificado, programado, reader.IsDBNull(8) ? null : reader.GetString(8));
                var semaforo = CumplimientoPoa.TieneFormulaValidada(reader.IsDBNull(8) ? null : reader.GetString(8))
                    ? CumplimientoPoa.Semaforo(cumplimiento) : null;
                var actividadId=reader.GetGuid(0);
                if(semaforo == "rojo") rojos.Add(actividadId,reader.GetString(10));
                rows.Add(new { actividadId, nombreActividad=reader.GetString(10), areaId=reader.GetGuid(11), responsable=reader.IsDBNull(12)?null:reader.GetString(12), accionCorrectiva=acciones.GetValueOrDefault(actividadId)?.Trim(), programado, unidad=reader.GetString(2), declarado, verificado,
                    pendientes=reader.GetInt64(5), detallePendiente=JsonDocument.Parse(reader.GetString(9)).RootElement.Clone(), poaVersionId=reader.GetGuid(6), productoVersionId=reader.GetGuid(7),
                    regla=reader.IsDBNull(8)?null:reader.GetString(8), sinReglaValidada=!CumplimientoPoa.TieneFormulaValidada(reader.IsDBNull(8)?null:reader.GetString(8)), cumplimientoVerificado=cumplimiento,
                    cumplimientoDeclarado=CumplimientoPoa.TieneFormulaValidada(reader.IsDBNull(8)?null:reader.GetString(8)) && programado>0 ? declarado/programado*100 : null,
                    semaforo,
                    sinReporte=declarado is null && programado>0 });
            }
        }
        if(rows.Count==0)return Invalid("No hay actividades oficiales de ese POA para el año seleccionado.");
        if(anticipado && (!cobertura.Any(r => r.Programado > 0) || cobertura.Any(r => r.Pendientes != 0 || r.Programado > 0 && r.Verificado < r.Programado))) return Results.UnprocessableEntity(new {title="El cierre anticipado requiere metas positivas totalmente cubiertas con resultados verificados y sin pendientes."});
        if(!rojos.Keys.ToHashSet().SetEquals(acciones.Keys))return Results.UnprocessableEntity(new {title="Asocia una acción correctiva a cada actividad en rojo antes de cerrar.",pendientes=rojos.Select(r=>new{id=r.Key,nombre=r.Value})});
        var snapshot=JsonSerializer.Serialize(new{periodo=start,fin=end.AddDays(-1),actividades=rows});
        const string insert="INSERT INTO sisplan.poa_cierre(id,poa_id,periodo,resultado) VALUES(@cid,@id,@periodo,@result::jsonb) RETURNING id,registrado_en";
        await using var add=new NpgsqlCommand(insert,session.Conexion,tx);add.Parameters.AddWithValue("cid",Guid.NewGuid());add.Parameters.AddWithValue("id",id);add.Parameters.AddWithValue("periodo",start);add.Parameters.AddWithValue("result",snapshot);
        try{await using var reader=await add.ExecuteReaderAsync(ct);await reader.ReadAsync(ct);var result=new{id=reader.GetGuid(0),periodo=start,resultado=JsonDocument.Parse(snapshot).RootElement.Clone(),registradoEn=reader.GetDateTime(1)};await reader.CloseAsync();await tx.CommitAsync(ct);return Results.Created($"/api/v1/poas/{id}/ejecucion",result);}catch(PostgresException ex)when(ex.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Problem(statusCode:409,title:"El trimestre ya tiene un cierre inmutable.");}
    }

    private static async Task<IResult> RegularizeAsync(Guid id, RegularizacionInput input, SesionInstitucional session, CancellationToken ct)
    {
        if(input.Decision is not ("validada" or "rechazada") || string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Length>1000 || input.PeriodoResolucion.Day!=1)return Invalid("Decisión, período de resolución o motivo inválido.");
        const string sql="""
            INSERT INTO sisplan.poa_regularizacion(id,cierre_id,evidencia_id,periodo_resolucion,decision,motivo)
            SELECT @rid,c.id,v.id,@resolved,@decision,@reason FROM sisplan.cierre_por_ambito c JOIN sisplan.poa_evidencia v ON v.id=@evidence JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id AND e.poa_id=c.poa_id
            WHERE c.id=@close AND c.poa_id=@id AND NOT EXISTS(SELECT FROM sisplan.poa_correccion_abierta h WHERE h.evidencia_id=v.id) AND @resolved>=c.periodo+interval '3 months' AND @resolved<=current_date AND EXISTS(SELECT FROM jsonb_array_elements(c.resultado->'actividades') a CROSS JOIN LATERAL jsonb_array_elements(a->'detallePendiente') d WHERE d->>'ejecucionId'=e.id::text AND d->'evidencias' ? v.id::text) AND e.periodo>=c.periodo AND e.periodo<c.periodo+INTERVAL '3 months'
            RETURNING id,registrada_en
            """;
        await using var command=new NpgsqlCommand(sql,session.Conexion);command.Parameters.AddWithValue("rid",Guid.NewGuid());command.Parameters.AddWithValue("id",id);command.Parameters.AddWithValue("close",input.CierreId);command.Parameters.AddWithValue("evidence",input.EvidenciaId);command.Parameters.AddWithValue("resolved",input.PeriodoResolucion);command.Parameters.AddWithValue("decision",input.Decision);command.Parameters.AddWithValue("reason",input.Motivo.Trim());
        try{await using var reader=await command.ExecuteReaderAsync(ct);if(!await reader.ReadAsync(ct))return Results.NotFound();return Results.Created($"/api/v1/poas/{id}/ejecucion",new{id=reader.GetGuid(0),registradaEn=reader.GetDateTime(1),periodoResolucion=input.PeriodoResolucion,decision=input.Decision});}catch(PostgresException ex)when(ex.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Problem(statusCode:409,title:"Esta evidencia ya fue regularizada para ese cierre.");}
    }

    private static async Task<IResult> ConsolidarAnual(Guid id,SesionInstitucional s,CancellationToken ct)
    {
        const string sql="""
            WITH mediciones AS (
              SELECT c.periodo,f.* FROM sisplan.cierre_por_ambito c
              CROSS JOIN LATERAL jsonb_to_recordset(c.resultado->'actividades') AS f("actividadId" uuid,unidad text,regla text,programado numeric,declarado numeric,verificado numeric)
              WHERE c.poa_id=@id
            ), totales AS (
              SELECT "actividadId",unidad,regla,
                CASE regla WHEN 'valor_final' THEN (array_agg(programado ORDER BY periodo DESC) FILTER(WHERE programado IS NOT NULL))[1] WHEN 'acumulativa' THEN sum(programado) END programado,
                CASE regla WHEN 'valor_final' THEN (array_agg(declarado ORDER BY periodo DESC) FILTER(WHERE programado IS NOT NULL))[1] WHEN 'acumulativa' THEN sum(declarado) END declarado,
                CASE regla WHEN 'valor_final' THEN (array_agg(verificado ORDER BY periodo DESC) FILTER(WHERE programado IS NOT NULL))[1] WHEN 'acumulativa' THEN sum(verificado) END verificado
              FROM mediciones GROUP BY "actividadId",unidad,regla
            )
            INSERT INTO sisplan.poa_cierre_anual(id,poa_id,resultado)
            SELECT @nuevo,p.id,jsonb_build_object('anio',p.anio,'actividadesAnuales',(SELECT jsonb_agg(to_jsonb(t)||jsonb_build_object('cumplimientoVerificado',verificado*100/nullif(programado,0),'cumplimientoDeclarado',declarado*100/nullif(programado,0)) ORDER BY "actividadId",unidad,regla) FROM totales t),'trimestres',jsonb_agg(jsonb_build_object('id',c.id,'periodo',c.periodo,'resultado',c.resultado) ORDER BY c.periodo),
              'reprogramacionesAlConsolidar',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'actividadId',r.actividad_id,'versionOrigen',r.version_base,'origen',r.origen,'destino',r.destino,'original',r.original,'cantidad',r.cantidad,'estado',r.estado) ORDER BY r.fecha,r.id),'[]'::jsonb) FROM sisplan.poa_reprogramacion r WHERE r.poa_id=p.id),
              'regularizacionesAlConsolidar',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.registrada_en,r.id),'[]'::jsonb) FROM sisplan.poa_regularizacion r JOIN sisplan.poa_cierre origen ON origen.id=r.cierre_id WHERE origen.poa_id=p.id))
            FROM sisplan.poa p JOIN sisplan.cierre_por_ambito c ON c.poa_id=p.id
            WHERE p.id=@id AND c.periodo=make_date(p.anio,extract(quarter FROM c.periodo)::int*3-2,1)
            GROUP BY p.id,p.anio HAVING count(*)=4
            ON CONFLICT(poa_id) DO NOTHING RETURNING id
            """;
        await using var cmd=s.CreateCommand(sql);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("nuevo",Guid.NewGuid());
        if (await cmd.ExecuteScalarAsync(ct) is not Guid)
            return Results.Problem(statusCode:409,title:"Se requieren los cuatro cierres trimestrales y no debe existir un cierre anual previo.");
        cmd.CommandText = "SELECT resultado::text FROM sisplan.anual_por_ambito WHERE id=@nuevo";
        return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json", statusCode:201);
    }

    private static IResult Denied()=>Results.Problem(statusCode:403,title:"El rol no puede registrar ejecución.");
    private static IResult Invalid(string message)=>Results.ValidationProblem(new Dictionary<string,string[]>{{"body",[message]}},statusCode:422);
}