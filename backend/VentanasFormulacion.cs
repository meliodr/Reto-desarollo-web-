using Npgsql;

namespace Sisplan.Api;

internal static class VentanasFormulacion
{
    private sealed record VentanaDto(Guid Id, string Tipo, int AnioInicio, int AnioFin, string Estado,
        string? Comentario, DateTime CreadaEn, DateTime? AutorizadaEn);
    private sealed record Propuesta(string Tipo, int AnioInicio, int AnioFin);
    private sealed record Nota(string? Comentario);

    public static void MapVentanasFormulacion(this RouteGroupBuilder api)
    {
        api.MapGet("/ventanas-formulacion", Listar);
        api.MapPost("/ventanas-formulacion", Proponer).RequireAuthorization("ProponerVentana");
        api.MapPatch("/ventanas-formulacion/{id:guid}/comentario", Comentar).RequireAuthorization("ComentarVentana");
        api.MapPost("/ventanas-formulacion/{id:guid}/autorizar", Autorizar).RequireAuthorization("AutorizarVentana");
    }

    internal static async Task<bool> AutorizadaPeiAsync(NpgsqlConnection connection, Guid peiId, CancellationToken ct,
        NpgsqlTransaction? tx = null)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.pei_version v JOIN sisplan.ventana_formulacion w
                ON w.tipo='pei' AND w.estado='autorizada' AND w.anio_inicio<=extract(year from v.fecha_inicio)::int
                AND w.anio_fin>=extract(year from v.fecha_fin)::int
                WHERE v.pei_id=@id)
            """, connection, tx);
        command.Parameters.AddWithValue("id", peiId);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    internal static async Task<bool> AutorizadaAsync(NpgsqlConnection connection, string tipo, int inicio, int fin,
        CancellationToken ct, NpgsqlTransaction? tx = null)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS (SELECT FROM sisplan.ventana_formulacion
                WHERE tipo=@tipo AND estado='autorizada' AND anio_inicio<=@inicio AND anio_fin>=@fin)
            """, connection, tx);
        command.Parameters.AddWithValue("tipo", tipo);
        command.Parameters.AddWithValue("inicio", inicio);
        command.Parameters.AddWithValue("fin", fin);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    private static async Task<IResult> Listar(SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            SELECT id,tipo,anio_inicio,anio_fin,estado,comentario,creada_en,autorizada_en
            FROM sisplan.ventana_formulacion ORDER BY tipo,anio_inicio DESC,id
            """);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<VentanaDto>();
        while (await reader.ReadAsync(ct)) rows.Add(Read(reader));
        return Results.Ok(rows);
    }

    private static async Task<IResult> Proponer(HttpRequest request, SesionInstitucional source, CancellationToken ct)
    {
        var role = source.Activa!.Rol;
        if (role is not ("AnalistaPlanificacion" or "DirectorPlanificacion")) return Results.Forbid();
        if (!request.HasJsonContentType()) return Results.Problem(statusCode:415,title:"Envía la propuesta como JSON.");
        Propuesta? input;
        try { input = await request.ReadFromJsonAsync<Propuesta>(ct); }
        catch (System.Text.Json.JsonException) { return Results.Problem(statusCode:400,title:"La propuesta no es JSON válido."); }
        if (input is null || input.Tipo is not ("poa" or "pei") || input.AnioInicio is < 1 or > 9999
            || input.AnioFin < input.AnioInicio || input.AnioFin > 9999)
            return Results.ValidationProblem(new Dictionary<string,string[]> { ["periodo"]=["Indica tipo POA/PEI e intervalo válido entre 1 y 9999."] });
        await using var command = source.CreateCommand("""
            INSERT INTO sisplan.ventana_formulacion(tipo,anio_inicio,anio_fin)
            VALUES (@tipo,@inicio,@fin)
            RETURNING id,tipo,anio_inicio,anio_fin,estado,comentario,creada_en,autorizada_en
            """);
        command.Parameters.AddWithValue("tipo", input.Tipo);
        command.Parameters.AddWithValue("inicio", input.AnioInicio);
        command.Parameters.AddWithValue("fin", input.AnioFin);
        await using var reader = await command.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return Results.Created($"/api/v1/ventanas-formulacion/{reader.GetGuid(0)}", Read(reader));
    }

    private static async Task<IResult> Comentar(Guid id, HttpRequest request, SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.Rol != "AdministradorInstitucional") return Results.Forbid();
        if (!request.HasJsonContentType()) return Results.Problem(statusCode:415,title:"Envía el comentario como JSON.");
        Nota? input;
        try { input = await request.ReadFromJsonAsync<Nota>(ct); }
        catch (System.Text.Json.JsonException) { return Results.Problem(statusCode:400,title:"El comentario no es JSON válido."); }
        var text = input?.Comentario?.Trim();
        if (string.IsNullOrWhiteSpace(text) || text.Length > 2000 || text.Contains('\0'))
            return Results.ValidationProblem(new Dictionary<string,string[]> { ["comentario"]=["Escribe un comentario de hasta 2000 caracteres."] });
        await using var command = source.CreateCommand("""
            UPDATE sisplan.ventana_formulacion SET comentario=@texto,comentario_emisor=@emisor,comentario_sujeto=@sujeto
            WHERE id=@id AND estado='propuesta'
            RETURNING id,tipo,anio_inicio,anio_fin,estado,comentario,creada_en,autorizada_en
            """);
        command.Parameters.AddWithValue("texto", text);
        command.Parameters.AddWithValue("emisor", source.Emisor);
        command.Parameters.AddWithValue("sujeto", source.Sujeto);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Results.Ok(Read(reader)) : Results.Conflict("La propuesta no existe o ya fue autorizada.");
    }

    private static async Task<IResult> Autorizar(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.Rol != "DirectorPlanificacion") return Results.Forbid();
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        await using (var serialization = new NpgsqlCommand("SELECT pg_advisory_xact_lock(1856372217)", source.Conexion, tx))
            await serialization.ExecuteNonQueryAsync(ct);
        await using (var overlap = new NpgsqlCommand("""
            SELECT v.tipo,v.anio_inicio,v.anio_fin FROM sisplan.ventana_formulacion v
            WHERE v.id=@id AND v.estado='propuesta' FOR UPDATE
            """, source.Conexion, tx))
        {
            overlap.Parameters.AddWithValue("id", id);
            await using var reader = await overlap.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return Results.Conflict("La propuesta no existe o ya fue autorizada.");
            var tipo = reader.GetString(0); var inicio = reader.GetInt32(1); var fin = reader.GetInt32(2);
            await reader.DisposeAsync();
            await using var existing = new NpgsqlCommand("""
                SELECT EXISTS(SELECT FROM sisplan.ventana_formulacion
                    WHERE tipo=@tipo AND estado='autorizada' AND int4range(anio_inicio,anio_fin,'[]') && int4range(@inicio,@fin,'[]'))
                """, source.Conexion, tx);
            existing.Parameters.AddWithValue("tipo", tipo); existing.Parameters.AddWithValue("inicio", inicio); existing.Parameters.AddWithValue("fin", fin);
            if (await existing.ExecuteScalarAsync(ct) is true) return Results.Problem(statusCode: 409, title: "Ya hay una ventana autorizada que se solapa para ese tipo de plan.");
        }
        await using var update = new NpgsqlCommand("""
            UPDATE sisplan.ventana_formulacion SET estado='autorizada',autorizacion_emisor=@emisor,
                autorizacion_sujeto=@sujeto,autorizada_en=clock_timestamp()
            WHERE id=@id AND estado='propuesta'
            RETURNING id,tipo,anio_inicio,anio_fin,estado,comentario,creada_en,autorizada_en
            """, source.Conexion, tx);
        update.Parameters.AddWithValue("id", id); update.Parameters.AddWithValue("emisor", source.Emisor); update.Parameters.AddWithValue("sujeto", source.Sujeto);
        await using var result = await update.ExecuteReaderAsync(ct);
        if (!await result.ReadAsync(ct)) return Results.Conflict("La propuesta cambió antes de autorizarse.");
        var dto = Read(result);
        await result.DisposeAsync();
        await tx.CommitAsync(ct);
        return Results.Ok(dto);
    }

    private static VentanaDto Read(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetString(1),
        reader.GetInt32(2), reader.GetInt32(3), reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5),
        reader.GetDateTime(6), reader.IsDBNull(7) ? null : reader.GetDateTime(7));
}
