using Npgsql;

namespace Sisplan.Api;

internal static class CalendarioEndpoints
{
    private sealed record Propuesta(DateOnly Periodo, string Zona, DateOnly[] Feriados, string? LimiteEntrega, string? InicioSolicitudes, string? LimiteSolicitudes);
    private sealed record PropuestaAnual(Propuesta[] Trimestres);

    // Sin desplazamiento, DateTimeOffset asumiría la zona de la máquina que aloja la API.
    private static bool Instante(string? texto, out DateTimeOffset valor) => DateTimeOffset.TryParseExact(texto,
        ["yyyy-MM-dd'T'HH:mm:ss.FFFFFFFzzz", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'", "yyyy-MM-dd'T'HH:mmzzz", "yyyy-MM-dd'T'HH:mm'Z'"],
        System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out valor);

    internal static void MapCalendario(this RouteGroupBuilder api)
    {
        api.MapGet("/calendario", async (SesionInstitucional s, CancellationToken ct) => {
            await using var cmd=s.CreateCommand("""
                SELECT c.id,c.periodo,c.zona,c.feriados,c.apertura,c.inicio_cierre,c.limite_entrega,c.inicio_solicitudes,c.limite_solicitudes,a.calendario_id IS NOT NULL
                FROM sisplan.calendario_trimestral c LEFT JOIN sisplan.calendario_aprobado a ON a.calendario_id=c.id
                ORDER BY c.periodo DESC,c.registrada_en DESC,c.id
                """);
            var rows=new List<object>(); await using var r=await cmd.ExecuteReaderAsync(ct);
            while(await r.ReadAsync(ct)) rows.Add(new { id=r.GetGuid(0),periodo=r.GetFieldValue<DateOnly>(1),zona=r.GetString(2),feriados=r.GetFieldValue<DateOnly[]>(3),apertura=r.GetFieldValue<DateOnly>(4),inicioCierre=r.GetFieldValue<DateOnly>(5),limiteEntrega=r.GetDateTime(6),inicioSolicitudes=r.GetDateTime(7),limiteSolicitudes=r.GetDateTime(8),aprobado=r.GetBoolean(9) });
            return Results.Ok(rows);
        });
        api.MapGet("/calendario/eventos", Eventos);
        api.MapPost("/calendario", (Propuesta p, SesionInstitucional s, CancellationToken ct) => Proponer(p, s, ct));
        api.MapPost("/calendario/anual", (PropuestaAnual p, SesionInstitucional s, CancellationToken ct) => ProponerAnual(p, s, ct));
        api.MapPost("/calendario/{id:guid}/aprobacion", async (Guid id,SesionInstitucional s,CancellationToken ct) => {
            if(s.Activa!.Rol!="SuperAdministrador")return Results.Forbid();
            await using var cmd=s.CreateCommand("INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE id=@id RETURNING calendario_id");cmd.Parameters.AddWithValue("id",id);
            try {return await cmd.ExecuteScalarAsync(ct) is Guid aprobado ? Results.Ok(new {id=aprobado}) : Results.NotFound();}
            catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Conflict(new {title="Ese trimestre ya tiene un calendario aprobado."});}
        });
    }

    private static async Task<IResult> ProponerAnual(PropuestaAnual anual, SesionInstitucional s, CancellationToken ct)
    {
        if (anual.Trimestres is not { Length: 4 } trimestres ||
            trimestres[0].Periodo.Year is 1 or 9999 || trimestres[0].Periodo.Month != 1 || trimestres[0].Periodo.Day != 1 ||
            !trimestres.Select((p, i) => p.Periodo == trimestres[0].Periodo.AddMonths(i * 3)).All(ok => ok)) return Invalid();
        await using var tx = await s.Conexion.BeginTransactionAsync(ct);
        foreach (var trimestre in trimestres)
        {
            var resultado = await Proponer(trimestre, s, ct, tx);
            if (resultado is not IStatusCodeHttpResult { StatusCode: 201 }) return resultado;
        }
        await tx.CommitAsync(ct);
        return Results.Created("/api/v1/calendario", new { anio = trimestres[0].Periodo.Year, cantidad = 4 });
    }

    private static async Task<IResult> Proponer(Propuesta p,SesionInstitucional s,CancellationToken ct, NpgsqlTransaction? tx = null)
    {
        if(s.Activa!.Rol!="AdministradorInstitucional")return Results.Forbid();
        if (!Instante(p.LimiteEntrega, out var entrega) || !Instante(p.InicioSolicitudes, out var inicio) || !Instante(p.LimiteSolicitudes, out var limite)) return Invalid();
        if(p.Periodo.Day!=1 || p.Periodo.Month is not (1 or 4 or 7 or 10) || p.Periodo.Year is 1 or 9999 || string.IsNullOrWhiteSpace(p.Zona) || p.Zona.Length>100 || p.Feriados is null || p.Feriados.Length>92) return Invalid();
        var fin=p.Periodo.AddMonths(3).AddDays(-1);
        var feriados=p.Feriados.ToHashSet();
        if(feriados.Any(f=>f<p.Periodo || f>fin))return Invalid();
        var apertura=fin;
        for(int dias=0;dias<20;){apertura=apertura.AddDays(-1); if(apertura<p.Periodo)return Invalid(); if(apertura.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) && !feriados.Contains(apertura))dias++;}
        // PostgreSQL resuelve la zona tanto al validar los instantes como al hacer efectiva la ventana.
        await using var cmd=s.CreateCommand("""
            INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes)
            SELECT @id,@periodo,z.name,@feriados,@apertura,@cierre,@entrega,@inicio,@limite FROM pg_timezone_names z WHERE z.name=@zona
            AND (@entrega AT TIME ZONE z.name)::date BETWEEN @apertura AND @fin
            AND (@inicio AT TIME ZONE z.name)::date BETWEEN @periodo AND @fin
            AND (@limite AT TIME ZONE z.name)::date BETWEEN @periodo AND @fin AND @inicio<=@limite RETURNING id
            """);
        if (tx is not null) cmd.Transaction = tx;
        cmd.Parameters.AddWithValue("id",Guid.NewGuid());cmd.Parameters.AddWithValue("periodo",p.Periodo);cmd.Parameters.AddWithValue("zona",p.Zona);cmd.Parameters.AddWithValue("feriados",feriados.Order().ToArray());cmd.Parameters.AddWithValue("apertura",apertura);cmd.Parameters.AddWithValue("cierre",fin.AddDays(-9));cmd.Parameters.AddWithValue("fin",fin);cmd.Parameters.AddWithValue("entrega",entrega.UtcDateTime);cmd.Parameters.AddWithValue("inicio",inicio.UtcDateTime);cmd.Parameters.AddWithValue("limite",limite.UtcDateTime);
        return await cmd.ExecuteScalarAsync(ct) is Guid id ? Results.Created("/api/v1/calendario",new {id,apertura,inicioCierre=fin.AddDays(-9)}) : Invalid();
    }
    // Agenda de solo lectura: reúne fechas que ya existen en el sistema. La sesión y las políticas de filas
    // delimitan la institución y el área; los módulos activos deciden qué fuentes se consultan.
    private static async Task<IResult> Eventos(DateOnly? desde, DateOnly? hasta, SesionInstitucional s, HttpResponse response, CancellationToken ct)
    {
        if (desde is null || hasta is null || hasta < desde || hasta.Value.DayNumber - desde.Value.DayNumber > 400)
            return Results.Problem(statusCode: 422, title: "Indica un rango de fechas válido de hasta 400 días.");
        response.Headers.CacheControl = "private, no-store";
        var activa = s.Activa!;
        var partes = new List<string>();
        if (activa.Modulos.Poa) partes.AddRange([CalendarioAprobado, Feriados, Vencimientos, PlanesPoa, VigenciaPoa]);
        if (activa.Modulos.Pei) partes.Add(PlanesPei);
        var eventos = new List<object>();
        if (partes.Count == 0) return Results.Ok(eventos);
        await using var cmd = s.CreateCommand("SELECT * FROM (" + string.Join(" UNION ALL ", partes) + """
            ) e(id, tipo, titulo, detalle, inicio, fin, ruta) WHERE e.inicio <= @hasta AND coalesce(e.fin, e.inicio) >= @desde ORDER BY e.inicio, e.tipo, e.titulo, e.id LIMIT 2000
            """);
        cmd.Parameters.AddWithValue("desde", desde.Value);
        cmd.Parameters.AddWithValue("hasta", hasta.Value);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            eventos.Add(new
            {
                id = r.GetString(0), tipo = r.GetString(1), titulo = r.GetString(2), detalle = r.IsDBNull(3) ? null : r.GetString(3),
                inicio = r.GetFieldValue<DateOnly>(4), fin = r.IsDBNull(5) ? (DateOnly?)null : r.GetFieldValue<DateOnly>(5),
                ruta = r.IsDBNull(6) ? null : r.GetString(6),
            });
        return Results.Ok(eventos);
    }

    private const string Aprobados = """
        (SELECT c.*, 'T'||extract(quarter FROM c.periodo)||' '||extract(year FROM c.periodo) AS nombre_trimestre,
                (c.periodo + interval '3 months' - interval '1 day')::date AS fin_trimestre
         FROM sisplan.calendario_aprobado ap JOIN sisplan.calendario_trimestral c ON c.id=ap.calendario_id)
        """;

    private const string CalendarioAprobado = """
        SELECT 'sol-'||c.id, 'solicitudes', 'Ventana de solicitudes · '||c.nombre_trimestre,
               'Hasta las '||to_char(c.limite_solicitudes AT TIME ZONE c.zona,'HH24:MI')||' ('||c.zona||')',
               (c.inicio_solicitudes AT TIME ZONE c.zona)::date, (c.limite_solicitudes AT TIME ZONE c.zona)::date, '/calendario'
        FROM 
        """ + Aprobados + """
         c
        UNION ALL
        SELECT 'ent-'||c.id, 'entrega', 'Límite de entrega de avances · '||c.nombre_trimestre,
               'Hasta las '||to_char(c.limite_entrega AT TIME ZONE c.zona,'HH24:MI')||' ('||c.zona||')',
               (c.limite_entrega AT TIME ZONE c.zona)::date, NULL::date, '/calendario'
        FROM 
        """ + Aprobados + """
         c
        UNION ALL
        SELECT 'eva-'||c.id, 'evaluacion', 'Abre la evaluación · '||c.nombre_trimestre,
               'Se registran avances y evidencias del trimestre', c.apertura, NULL::date, '/calendario'
        FROM 
        """ + Aprobados + """
         c
        UNION ALL
        SELECT 'fas-'||c.id, 'cierre', 'Fase de cierre · '||c.nombre_trimestre,
               'Revisión final antes del cierre del trimestre', c.inicio_cierre, c.fin_trimestre, '/calendario'
        FROM 
        """ + Aprobados + """
         c
        UNION ALL
        SELECT 'cie-'||c.id, 'cierre', 'Cierre del '||c.nombre_trimestre,
               'Último día del trimestre', c.fin_trimestre, NULL::date, '/calendario'
        FROM 
        """ + Aprobados + " c";

    private const string Feriados = """
        SELECT 'fer-'||c.id||'-'||f, 'feriado', 'Día feriado', 'No cuenta como día hábil', f, NULL::date, NULL
        FROM sisplan.calendario_aprobado ap JOIN sisplan.calendario_trimestral c ON c.id=ap.calendario_id
        CROSS JOIN LATERAL unnest(c.feriados) f
        """;

    // La fecha de fin vigente es la de la versión oficial más reciente; las actividades que esa versión excluyó no vencen.
    private const string Vencimientos = """
        SELECT 'act-'||a.id, 'vencimiento', 'Vence: '||coalesce(o.item->>'nombre', a.nombre), 'POA '||p.anio,
               coalesce((o.item->>'fecha_fin')::date, a.fecha_fin), NULL::date, '/poas/'||p.id||'/ejecucion'
        FROM sisplan.poa_actividad a JOIN sisplan.poa p ON p.id=a.poa_id
        LEFT JOIN LATERAL (
            SELECT v.id AS version, (SELECT x FROM jsonb_array_elements(v.contenido->'actividades') x WHERE x->>'id'=a.id::text) AS item
            FROM (SELECT composiciones FROM sisplan.poa_version_oficial WHERE poa_id=a.poa_id ORDER BY numero DESC LIMIT 1) ov
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(ov.composiciones) AND cp.producto_id=a.producto_id
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id) o ON true
        WHERE o.version IS NULL OR o.item IS NOT NULL
        """;

    private const string PlanesPoa = """
        SELECT 'poa-'||t.id, 'aprobacion',
               'POA '||p.anio||CASE t.estado_nuevo WHEN 'aprobado' THEN ' aprobado' ELSE ' en ejecución' END,
               'Cambio de estado registrado', t.registrada_en::date, NULL::date, '/poas/'||p.id
        FROM sisplan.poa_transicion t JOIN sisplan.poa p ON p.id=t.poa_id
        WHERE t.estado_nuevo IN ('aprobado','en_ejecucion')
        """;

    private const string VigenciaPoa = """
        SELECT 'poi-'||p.id, 'plan', 'Inicia el POA '||p.anio, NULL, p.fecha_inicio, NULL::date, '/poas/'||p.id FROM sisplan.poa p
        UNION ALL
        SELECT 'pof-'||p.id, 'plan', 'Termina el POA '||p.anio, NULL, p.fecha_fin, NULL::date, '/poas/'||p.id FROM sisplan.poa p
        """;

    private const string PlanesPei = """
        SELECT 'pei-'||t.pei_version_id||'-'||t.revision, 'aprobacion',
               CASE t.accion WHEN 'aprobar' THEN 'PEI aprobado: ' ELSE 'PEI publicado: ' END||v.nombre,
               'Versión '||v.numero, t.registrada_en::date, NULL::date, '/peis/'||v.pei_id
        FROM sisplan.pei_transicion t JOIN sisplan.pei_version v ON v.id=t.pei_version_id
        WHERE t.accion IN ('aprobar','publicar')
        """;

    private static IResult Invalid()=>Results.Problem(statusCode:422,title:"Revisa el trimestre, la zona, los feriados y los límites de entrega y solicitudes.");
}
