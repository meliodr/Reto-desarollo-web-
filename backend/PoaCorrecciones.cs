using System.Text.Json.Serialization;
using Npgsql;

namespace Sisplan.Api;

internal static class PoaCorrecciones
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record Cambio(string? Accion, string? Detalle, Guid? Expediente, string? Campo = null, string? Valor = null);
    private static readonly HashSet<string> Tipos = ["pdf", "excel", "imagen", "acta", "contrato", "url"];

    internal static void MapPoaCorrecciones(this RouteGroupBuilder api)
    {
        var ruta = api.MapGroup("/poas/{id:guid}/ejecucion/evidencias/{evidencia:guid}/correcciones");
        ruta.MapGet("", async (Guid id, Guid evidencia, SesionInstitucional s, CancellationToken ct) =>
        {
            await using var cmd = s.CreateCommand("SELECT h.expediente,h.paso,h.accion,h.detalle,h.emisor,h.sujeto,h.fecha,h.campo,h.valor,h.paso+1=sisplan.paso_retirada_correccion(h.expediente,v.id) IS TRUE FROM sisplan.poa_correccion_evidencia h JOIN sisplan.poa_evidencia v ON v.id=h.evidencia_id JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id WHERE e.poa_id=@id AND v.id=@ev ORDER BY h.fecha,h.paso");
            cmd.Parameters.AddWithValue("id", id); cmd.Parameters.AddWithValue("ev", evidencia);
            await using var r = await cmd.ExecuteReaderAsync(ct); var historial = new List<object>();
            while (await r.ReadAsync(ct)) historial.Add(new { expediente = r.GetGuid(0), paso = r.GetInt32(1), accion = r.GetString(2), detalle = r.GetString(3), emisor = r.GetString(4), sujeto = r.GetString(5), fecha = r.GetDateTime(6), campo = r.IsDBNull(7) ? null : r.GetString(7), valor = r.IsDBNull(8) ? null : r.GetString(8), puedeRetirar = r.GetBoolean(9) });
            return Results.Ok(historial);
        });
        ruta.MapPost("", Registrar);
    }

    private static async Task<IResult> Retirar(Guid id, Guid evidencia, Guid expediente, string detalle,
        SesionInstitucional s, CancellationToken ct)
    {
        // La restricción única impide que retirada y decisión ganen el mismo paso.
        await using var cmd = s.CreateCommand("""
            INSERT INTO sisplan.poa_correccion_evidencia(id,evidencia_id,expediente,paso,accion,detalle,campo,valor)
            SELECT @evento,v.id,h.id,p.paso,'retirar',@detalle,h.campo,h.valor
            FROM sisplan.poa_correccion_evidencia h
            JOIN sisplan.poa_evidencia v ON v.id=h.evidencia_id
            JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id
            CROSS JOIN (SELECT sisplan.paso_retirada_correccion(@exp,@ev) AS paso) p
            WHERE e.poa_id=@id AND v.id=@ev AND h.id=@exp AND h.paso=1 AND p.paso IS NOT NULL
            ON CONFLICT(expediente,paso) DO NOTHING RETURNING paso,fecha
            """);
        cmd.Parameters.AddWithValue("evento", Guid.NewGuid());
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("ev", evidencia);
        cmd.Parameters.AddWithValue("exp", expediente);
        cmd.Parameters.AddWithValue("detalle", detalle);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            return Results.Problem(statusCode: 409, title: "Solo el solicitante puede retirar una corrección pendiente de decisión.");
        return Results.Created($"/api/v1/poas/{id}/ejecucion/evidencias/{evidencia}/correcciones",
            new { expediente, paso = reader.GetInt32(0), fecha = reader.GetDateTime(1) });
    }

    private static async Task<IResult> Registrar(Guid id, Guid evidencia, Cambio cambio, SesionInstitucional s, CancellationToken ct)
    {
        var structured = cambio.Campo is not null || cambio.Valor is not null;
        if (cambio.Accion == "solicitar" && !structured)
            return Results.UnprocessableEntity(new { title = "Indica el campo y el valor que solicitas corregir." });
        if (structured && (cambio.Accion is not ("solicitar" or "corregir") || cambio.Campo is not ("referencia" or "tipo") || string.IsNullOrWhiteSpace(cambio.Valor) || cambio.Valor.Length > 2048 || cambio.Valor.Contains('\0') || cambio.Campo == "tipo" && !Tipos.Contains(cambio.Valor)))
            return Results.UnprocessableEntity(new { title = "Solo se corrigen referencia o tipo, con un valor válido." });
        var rol = s.Activa!.Rol;
        if (cambio.Accion == "retirar")
        {
            if (rol != "ResponsableArea") return Results.Forbid();
            if (cambio.Expediente is not Guid solicitud || string.IsNullOrWhiteSpace(cambio.Detalle)
                || cambio.Detalle.Length > 2048 || cambio.Detalle.Contains('\0'))
                return Results.UnprocessableEntity(new { title = "Indica el expediente y el motivo de la retirada." });
            return await Retirar(id, evidencia, solicitud, cambio.Detalle.Trim(), s, ct);
        }
        var paso = cambio.Accion switch { "solicitar" => 1, "remitir" => 2, "autorizar" => 3, "denegar" when rol == "DirectorArea" => 2, "denegar" => 3, "corregir" => 4, "validar" or "observar" => 5, _ => 0 };
        if (paso == 0 || (paso == 1) != (cambio.Expediente is null) || string.IsNullOrWhiteSpace(cambio.Detalle) || cambio.Detalle.Length > 2048 || cambio.Detalle.Contains('\0')) return Results.UnprocessableEntity();
        if (!(paso switch { 1 or 4 => rol == "ResponsableArea", 2 => rol == "DirectorArea", 3 => rol is "AnalistaPlanificacion" or "DirectorPlanificacion" or "Planificador", _ => rol is "DirectorArea" or "DirectorPlanificacion" })) return Results.Forbid();
        var evento = Guid.NewGuid(); var expediente = cambio.Expediente ?? evento;
        const string sql = """
            INSERT INTO sisplan.poa_correccion_evidencia(id,evidencia_id,expediente,paso,accion,detalle,campo,valor)
            SELECT @evento,v.id,@exp,@paso,@accion,@detalle,
                   CASE WHEN @paso=1 THEN @campo ELSE (SELECT h.campo FROM sisplan.poa_correccion_evidencia h WHERE h.expediente=@exp AND h.paso=1) END,
                   CASE WHEN @paso=1 THEN @valor ELSE (SELECT h.valor FROM sisplan.poa_correccion_evidencia h WHERE h.expediente=@exp AND h.paso=1) END
            FROM sisplan.poa_evidencia v JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id JOIN sisplan.poa_actividad a ON a.id=e.actividad_id
            WHERE e.poa_id=@id AND v.id=@ev
              AND (@paso NOT IN (1,4) OR (v.autor_emisor=current_setting('sisplan.emisor') AND v.autor_sujeto=current_setting('sisplan.sujeto') AND a.responsable_emisor=v.autor_emisor AND a.responsable_sujeto=v.autor_sujeto))
              AND (@paso<>1 OR (NOT EXISTS(SELECT FROM sisplan.poa_correccion_abierta h WHERE h.evidencia_id=v.id) AND sisplan.ventana_abierta(e.periodo,true) AND NOT EXISTS(SELECT FROM sisplan.poa_cierre c WHERE c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date)))
              AND (@paso=1 OR EXISTS(SELECT FROM sisplan.poa_correccion_evidencia h WHERE h.evidencia_id=v.id AND h.expediente=@exp AND h.paso=@paso-1 AND h.accion=CASE @paso WHEN 2 THEN 'solicitar' WHEN 3 THEN 'remitir' WHEN 4 THEN 'autorizar' WHEN 5 THEN 'corregir' END))
              AND (@paso<>4 OR NOT EXISTS(SELECT FROM sisplan.poa_correccion_evidencia h WHERE h.expediente=@exp AND h.paso=1 AND h.campo IS NOT NULL AND (h.campo IS DISTINCT FROM @campo OR h.valor IS DISTINCT FROM @valor)))
              AND (@paso<>1 OR @campo IS DISTINCT FROM 'tipo' OR NOT EXISTS(SELECT FROM sisplan.poa_archivo_evidencia f WHERE f.evidencia_id=v.id))
              AND NOT EXISTS(SELECT FROM sisplan.poa_regularizacion r WHERE r.evidencia_id=v.id)
            ON CONFLICT(expediente,paso) DO NOTHING RETURNING fecha
            """;
        await using var cmd = s.CreateCommand(sql);
        cmd.Parameters.AddWithValue("evento", evento); cmd.Parameters.AddWithValue("exp", expediente); cmd.Parameters.AddWithValue("id", id); cmd.Parameters.AddWithValue("ev", evidencia); cmd.Parameters.AddWithValue("paso", paso); cmd.Parameters.AddWithValue("accion", cambio.Accion!); cmd.Parameters.AddWithValue("detalle", cambio.Detalle.Trim());
        cmd.Parameters.AddWithValue("campo", (object?)cambio.Campo ?? DBNull.Value); cmd.Parameters.AddWithValue("valor", (object?)cambio.Valor ?? DBNull.Value);
        return await cmd.ExecuteScalarAsync(ct) is DateTime fecha ? Results.Created($"/api/v1/poas/{id}/ejecucion/evidencias/{evidencia}/correcciones", new { expediente, paso, fecha }) : Results.Problem(statusCode: 409, title: "La ventana, el responsable o el estado del expediente no permiten esta operación.");
    }
}
