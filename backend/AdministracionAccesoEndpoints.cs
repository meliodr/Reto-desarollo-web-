using Npgsql;

namespace Sisplan.Api;

internal static class AdministracionAccesoEndpoints
{
    private sealed record Miembro(string Emisor, string Sujeto, string Rol, bool Activa);
    private sealed record Solicitud(Guid Id, string SolicitanteEmisor, string SolicitanteSujeto,
        string ObjetivoEmisor, string ObjetivoSujeto, string Operacion, string Estado, string Motivo,
        string? Observacion, DateTime CreadaEn, DateTime? DecididaEn);
    private sealed record NuevaSolicitud(string? ObjetivoEmisor, string? ObjetivoSujeto,
        string? Operacion, string? Motivo);
    private sealed record DecisionSolicitud(bool? Aprobar, string? Observacion);

    public static void MapAdministracionAcceso(this RouteGroupBuilder api)
    {
        var administracion = api.MapGroup("/administracion/accesos");
        administracion.MapGet("/miembros", MiembrosAsync).RequireAuthorization("AdministrarAccesos");
        administracion.MapGet("/solicitudes", SolicitudesAsync).RequireAuthorization("ConsultarSolicitudesAcceso");
        administracion.MapPost("/solicitudes", SolicitarAsync).RequireAuthorization("AdministrarAccesos");
        administracion.MapPost("/solicitudes/{id:guid}/decision", DecidirAsync)
            .RequireAuthorization("AprobarAccesos");
    }

    private static async Task<IResult> MiembrosAsync(SesionInstitucional sesion, CancellationToken ct)
    {
        const string sql = """
            SELECT emisor,sujeto,rol,activa FROM sisplan.membresia
            WHERE institucion_id=@institucion AND rol<>'SuperAdministrador'
            ORDER BY sujeto,emisor;
            """;
        await using var command = sesion.CreateCommand(sql);
        command.Parameters.AddWithValue("institucion", sesion.Activa!.Id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var miembros = new List<Miembro>();
        while (await reader.ReadAsync(ct))
            miembros.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetBoolean(3)));
        return Results.Ok(miembros);
    }

    private static async Task<IResult> SolicitudesAsync(SesionInstitucional sesion, CancellationToken ct)
    {
        const string sql = """
            SELECT id,solicitante_emisor,solicitante_sujeto,objetivo_emisor,objetivo_sujeto,
                   operacion,estado,motivo,observacion,creada_en,decidida_en
            FROM sisplan.solicitud_acceso WHERE institucion_id=@institucion ORDER BY creada_en DESC LIMIT 200;
            """;
        await using var command = sesion.CreateCommand(sql);
        command.Parameters.AddWithValue("institucion", sesion.Activa!.Id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var solicitudes = new List<Solicitud>();
        while (await reader.ReadAsync(ct))
            solicitudes.Add(Read(reader));
        return Results.Ok(solicitudes);
    }

    private static async Task<IResult> SolicitarAsync(NuevaSolicitud? input, SesionInstitucional sesion, CancellationToken ct)
    {
        if (input is null || string.IsNullOrWhiteSpace(input.ObjetivoEmisor) || input.ObjetivoEmisor.Length > 500
            || string.IsNullOrWhiteSpace(input.ObjetivoSujeto) || input.ObjetivoSujeto.Length > 500
            || input.Operacion is not ("deshabilitar" or "reactivar")
            || string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Trim().Length > 1000)
            return Results.Problem(statusCode: 422, title: "Indica una cuenta institucional, una acción y un motivo de hasta 1000 caracteres.");

        await using var command = sesion.CreateCommand("""
            INSERT INTO sisplan.solicitud_acceso(institucion_id,solicitante_emisor,solicitante_sujeto,
                objetivo_emisor,objetivo_sujeto,operacion,motivo)
            SELECT @institucion,@emisor,@sujeto,m.emisor,m.sujeto,@operacion,@motivo
            FROM sisplan.membresia m
            WHERE m.institucion_id=@institucion AND m.emisor=@objetivo_emisor AND m.sujeto=@objetivo_sujeto
              AND m.rol<>'SuperAdministrador'
              AND ((@operacion='deshabilitar' AND m.activa) OR (@operacion='reactivar' AND NOT m.activa))
            RETURNING id;
            """);
        command.Parameters.AddWithValue("institucion", sesion.Activa!.Id);
        command.Parameters.AddWithValue("emisor", sesion.Emisor);
        command.Parameters.AddWithValue("sujeto", sesion.Sujeto);
        command.Parameters.AddWithValue("objetivo_emisor", input.ObjetivoEmisor);
        command.Parameters.AddWithValue("objetivo_sujeto", input.ObjetivoSujeto);
        command.Parameters.AddWithValue("operacion", input.Operacion);
        command.Parameters.AddWithValue("motivo", input.Motivo.Trim());
        try
        {
            if (await command.ExecuteScalarAsync(ct) is Guid id)
                return Results.Created($"/api/v1/administracion/accesos/solicitudes/{id:D}", new { id });
        }
        catch (PostgresException error) when (error.SqlState is PostgresErrorCodes.UniqueViolation)
        {
            return Results.Problem(statusCode: 409, title: "La cuenta ya tiene una solicitud pendiente.");
        }
        return Results.Problem(statusCode: 404, title: "La cuenta no existe en la institución o ya tiene ese estado.");
    }

    private static async Task<IResult> DecidirAsync(Guid id, DecisionSolicitud? input,
        SesionInstitucional sesion, CancellationToken ct)
    {
        if (input?.Aprobar is null || input.Observacion?.Length > 1000)
            return Results.Problem(statusCode: 422, title: "Indica aprobar o rechazar y una observación de hasta 1000 caracteres.");

        await using var transaction = await sesion.Conexion.BeginTransactionAsync(ct);
        try
        {
            await using var lookup = new NpgsqlCommand("""
                SELECT objetivo_emisor,objetivo_sujeto,operacion FROM sisplan.solicitud_acceso
                WHERE institucion_id=@institucion AND id=@id AND estado='pendiente' FOR UPDATE;
                """, sesion.Conexion, transaction);
            lookup.Parameters.AddWithValue("institucion", sesion.Activa!.Id);
            lookup.Parameters.AddWithValue("id", id);
            string objetivoEmisor, objetivoSujeto, operacion;
            await using (var reader = await lookup.ExecuteReaderAsync(ct))
            {
                if (!await reader.ReadAsync(ct))
                    return Results.Problem(statusCode: 404, title: "No hay una solicitud pendiente con ese identificador.");
                objetivoEmisor = reader.GetString(0);
                objetivoSujeto = reader.GetString(1);
                operacion = reader.GetString(2);
            }

            var estado = input.Aprobar.Value ? "aprobada" : "rechazada";
            await using (var update = new NpgsqlCommand("""
                UPDATE sisplan.solicitud_acceso SET estado=@estado, decision_emisor=@emisor,
                    decision_sujeto=@sujeto, observacion=@observacion, decidida_en=clock_timestamp()
                WHERE institucion_id=@institucion AND id=@id AND estado='pendiente';
                """, sesion.Conexion, transaction))
            {
                update.Parameters.AddWithValue("estado", estado);
                update.Parameters.AddWithValue("emisor", sesion.Emisor);
                update.Parameters.AddWithValue("sujeto", sesion.Sujeto);
                update.Parameters.AddWithValue("observacion", (object?)input.Observacion?.Trim() ?? DBNull.Value);
                update.Parameters.AddWithValue("institucion", sesion.Activa.Id);
                update.Parameters.AddWithValue("id", id);
                if (await update.ExecuteNonQueryAsync(ct) != 1)
                    return Results.Problem(statusCode: 409, title: "La solicitud ya fue resuelta.");
            }
            if (input.Aprobar.Value)
            {
                await using var updateMember = new NpgsqlCommand("""
                    UPDATE sisplan.membresia SET activa=@activa
                    WHERE institucion_id=@institucion AND emisor=@emisor AND sujeto=@sujeto
                      AND rol<>'SuperAdministrador' AND activa IS DISTINCT FROM @activa;
                    """, sesion.Conexion, transaction);
                updateMember.Parameters.AddWithValue("activa", operacion == "reactivar");
                updateMember.Parameters.AddWithValue("institucion", sesion.Activa.Id);
                updateMember.Parameters.AddWithValue("emisor", objetivoEmisor);
                updateMember.Parameters.AddWithValue("sujeto", objetivoSujeto);
                if (await updateMember.ExecuteNonQueryAsync(ct) != 1)
                    return Results.Problem(statusCode: 409, title: "El estado de la cuenta cambió; no se aplicó la decisión.");
            }
            await transaction.CommitAsync(ct);
            return Results.Ok(new { id, estado, accesoActualizado = input.Aprobar.Value });
        }
        catch
        {
            await transaction.RollbackAsync(ct);
            throw;
        }
    }

    private static Solicitud Read(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetString(1),
        reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetString(6),
        reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8), reader.GetDateTime(9),
        reader.IsDBNull(10) ? null : reader.GetDateTime(10));
}
