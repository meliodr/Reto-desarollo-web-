using NpgsqlTypes;

namespace Sisplan.Api;

internal static class InstitucionEndpoints
{
    private sealed record Dependencia(Guid Id, string Nombre, bool Activa);
    private sealed record Periodo(Guid Id, string Nombre, DateOnly FechaInicio, DateOnly FechaFin);
    private sealed record Unidad(string Codigo, string Nombre);
    private sealed record Evento(long Id, Guid InstitucionId, string Emisor, string Sujeto,
        string Accion, string Entidad, string Referencia, DateTime Fecha);

    public static void MapInstitucional(this RouteGroupBuilder api)
    {
        api.MapGet("/sesion", (SesionInstitucional sesion) => Results.Ok(new
        {
            Actor = new { sesion.Emisor, sesion.Sujeto },
            sesion.Instituciones,
            InstitucionActivaId = sesion.Activa!.Id
        })).WithMetadata(new PermiteInvolucrado());
        api.MapGet("/organizacion", OrganizacionAsync);
        api.MapGet("/organizacion/directorio", DirectorioAsync);
        api.MapGet("/auditoria/{id:long}", DetalleAsync).RequireAuthorization("ConsultarAuditoria");
        api.MapGet("/auditoria", AuditoriaAsync).RequireAuthorization("ConsultarAuditoria");
    }

    private static async Task<IResult> DirectorioAsync(SesionInstitucional sesion, CancellationToken ct)
    {
        await using var command = sesion.CreateCommand("""
            SELECT l.emisor,l.sujeto,l.nombre,l.cargo,l.dependencia_id,d.nombre,l.centro_costo,l.nivel,
                   l.encargado,(l.activo AND d.activa)
            FROM sisplan.directorio_laboral l JOIN sisplan.dependencia d
                ON (d.institucion_id,d.id)=(l.institucion_id,l.dependencia_id)
            WHERE l.institucion_id=sisplan.institucion_actual()
            ORDER BY d.nombre,l.nombre,l.emisor,l.sujeto;
            """);
        var personas = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            personas.Add(new {
                emisor=reader.GetString(0), sujeto=reader.GetString(1), nombre=reader.GetString(2),
                cargo=reader.GetString(3), dependenciaId=reader.GetGuid(4), dependencia=reader.GetString(5),
                centroCosto=reader.IsDBNull(6) ? null : reader.GetString(6),
                nivel=reader.IsDBNull(7) ? null : (int?)reader.GetInt32(7),
                encargado=reader.GetBoolean(8), activo=reader.GetBoolean(9)
            });
        return Results.Ok(personas);
    }

    private static async Task<IResult> OrganizacionAsync(SesionInstitucional sesion, CancellationToken ct)
    {
        const string sql = """
            SELECT id, nombre, activa FROM sisplan.dependencia
            WHERE institucion_id = @institucion AND (@area IS NULL OR id = @area) ORDER BY nombre, id;
            SELECT id, nombre, fecha_inicio, fecha_fin FROM sisplan.periodo
            WHERE institucion_id = @institucion ORDER BY fecha_inicio, id;
            SELECT codigo, nombre FROM sisplan.unidad_medida WHERE institucion_id = @institucion AND activa ORDER BY codigo;
            """;
        var activa = sesion.Activa!;
        await using var command = sesion.CreateCommand(sql);
        command.Parameters.AddWithValue("institucion", activa.Id);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid,
            (object?)(activa.LimitadaAlArea ? activa.DependenciaId : null) ?? DBNull.Value);
        var dependencias = new List<Dependencia>();
        var periodos = new List<Periodo>();
        var unidadesMedida = new List<Unidad>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            dependencias.Add(new(reader.GetGuid(0), reader.GetString(1), reader.GetBoolean(2)));
        await reader.NextResultAsync(ct);
        while (await reader.ReadAsync(ct))
            periodos.Add(new(reader.GetGuid(0), reader.GetString(1), reader.GetFieldValue<DateOnly>(2), reader.GetFieldValue<DateOnly>(3)));
        await reader.NextResultAsync(ct);
        while (await reader.ReadAsync(ct))
            unidadesMedida.Add(new(reader.GetString(0), reader.GetString(1)));
        return Results.Ok(new { dependencias, periodos, unidadesMedida });
    }

    private static async Task<IResult> DetalleAsync(long id, SesionInstitucional sesion, HttpResponse response, CancellationToken ct)
    {
        // No devolver documentos, adjuntos, credenciales ni instantáneas completas al cliente.
        await using var cmd = sesion.CreateCommand("""
            SELECT (SELECT coalesce(jsonb_object_agg(campo, jsonb_build_object(
                'anterior',previo,'nuevo',posterior)), '{}'::jsonb)
              FROM (
                SELECT campo, a.anterior->campo AS previo, a.nuevo->campo AS posterior
                FROM unnest(ARRAY['nombre','codigo','accion','estado','estado_anterior','estado_nuevo',
                'suscripcion_desde','suscripcion_hasta','suscripcion_suspendida','zona','pei_habilitado','poa_habilitado',
                'consulta','consultada_en','consulta_sujeto','decision_sujeto','decidida_en','revision_base',
                'motivo','motivo_revision','justificacion','decision','observacion','revision','numero',
                'version','version_origen_id','version_base','pei_version_id','producto_version_id',
                'version_origen','version_destino','version_vigente','version_propuesta',
                'poa_id','producto_id','poa_destino','producto_destino','anio_destino',
                'poa_version_id','solicitud_id','expediente','fecha_inicio','fecha_fin','periodo','anio',
                'unidad','meta','valor','cantidad','regla','meses','activo','activa','rol','dependencia_id',
                'avanzar','evidenciar','actividad_id','version_id','operacion','responsabilidad',
                'permiso_pei','permiso_poa','solo_lectura','solicitante_sujeto','objetivo_sujeto',
                'solicitante_emisor','objetivo_emisor','decision_emisor']) AS campos(campo)
                UNION ALL
                -- Las decisiones solo aportan campos explícitos del evento, nunca el expediente completo.
                SELECT 'motivo_decision', a.anterior #> '{decisiones,-1,motivo}', a.nuevo #> '{decisiones,-1,motivo}'
                WHERE a.entidad IN ('poa_modificacion','poa_descarte','poa_reprogramacion','poa_continuidad')
                UNION ALL
                SELECT 'version_poa', NULL::jsonb, coalesce(a.nuevo->'version_poa', a.nuevo #> '{decisiones,-1,versionPoa}')
                WHERE a.entidad IN ('poa_modificacion','poa_descarte','poa_reprogramacion')
                  AND a.nuevo->>'estado'='aplicada' AND a.anterior->>'estado' IS DISTINCT FROM 'aplicada'
                UNION ALL
                SELECT 'version_producto', a.anterior->'version_base',
                       coalesce(a.nuevo->'version_producto', a.nuevo #> '{decisiones,-1,versionProducto}')
                WHERE a.entidad IN ('poa_modificacion','poa_descarte','poa_reprogramacion')
                  AND a.nuevo->>'estado'='aplicada' AND a.anterior->>'estado' IS DISTINCT FROM 'aplicada'
              ) cambios WHERE previo IS DISTINCT FROM posterior)::text
            FROM sisplan.auditoria a WHERE a.institucion_id=@institucion AND a.id=@id
            """);
        cmd.Parameters.AddWithValue("id",id);
        cmd.Parameters.AddWithValue("institucion",sesion.Activa!.Id);
        response.Headers.CacheControl="private, no-store";
        return await cmd.ExecuteScalarAsync(ct) is string json ? Results.Content(json,"application/json") : Results.NotFound();
    }

    private static async Task<IResult> AuditoriaAsync(long? antesDe, SesionInstitucional sesion, CancellationToken ct)
    {
        if (antesDe is <= 0)
            return Results.Problem(statusCode: 400, title: "El cursor de auditoría debe ser un entero positivo.");
        const string sql = """
            SELECT id, institucion_id, emisor, sujeto, accion, entidad, referencia, fecha FROM sisplan.auditoria
            WHERE institucion_id = @institucion AND (@antes IS NULL OR id < @antes)
            ORDER BY id DESC LIMIT 100;
            """;
        await using var command = sesion.CreateCommand(sql);
        command.Parameters.AddWithValue("institucion", sesion.Activa!.Id);
        command.Parameters.AddWithValue("antes", NpgsqlDbType.Bigint, (object?)antesDe ?? DBNull.Value);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var eventos = new List<Evento>();
        while (await reader.ReadAsync(ct))
            eventos.Add(new(reader.GetInt64(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3),
                reader.GetString(4), reader.GetString(5), reader.GetString(6), reader.GetDateTime(7)));
        return Results.Ok(eventos);
    }
}
