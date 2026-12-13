using Npgsql;

namespace Sisplan.Api;

internal static class CalendarioEndpoints
{
    private sealed record Propuesta(DateOnly Periodo, string Zona, DateOnly[] Feriados, string? LimiteEntrega, string? InicioSolicitudes, string? LimiteSolicitudes);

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
        api.MapPost("/calendario", Proponer);
        api.MapPost("/calendario/{id:guid}/aprobacion", async (Guid id,SesionInstitucional s,CancellationToken ct) => {
            if(s.Activa!.Rol!="SuperAdministrador")return Results.Forbid();
            await using var cmd=s.CreateCommand("INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id) SELECT periodo,id FROM sisplan.calendario_trimestral WHERE id=@id RETURNING calendario_id");cmd.Parameters.AddWithValue("id",id);
            try {return await cmd.ExecuteScalarAsync(ct) is Guid aprobado ? Results.Ok(new {id=aprobado}) : Results.NotFound();}
            catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Conflict(new {title="Ese trimestre ya tiene un calendario aprobado."});}
        });
    }

    private static async Task<IResult> Proponer(Propuesta p,SesionInstitucional s,CancellationToken ct)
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
        cmd.Parameters.AddWithValue("id",Guid.NewGuid());cmd.Parameters.AddWithValue("periodo",p.Periodo);cmd.Parameters.AddWithValue("zona",p.Zona);cmd.Parameters.AddWithValue("feriados",feriados.Order().ToArray());cmd.Parameters.AddWithValue("apertura",apertura);cmd.Parameters.AddWithValue("cierre",fin.AddDays(-9));cmd.Parameters.AddWithValue("fin",fin);cmd.Parameters.AddWithValue("entrega",entrega.UtcDateTime);cmd.Parameters.AddWithValue("inicio",inicio.UtcDateTime);cmd.Parameters.AddWithValue("limite",limite.UtcDateTime);
        return await cmd.ExecuteScalarAsync(ct) is Guid id ? Results.Created("/api/v1/calendario",new {id,apertura,inicioCierre=fin.AddDays(-9)}) : Invalid();
    }
    private static IResult Invalid()=>Results.Problem(statusCode:422,title:"Revisa el trimestre, la zona, los feriados y los límites de entrega y solicitudes.");
}
