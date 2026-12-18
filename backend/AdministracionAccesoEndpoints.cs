using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static class AdministracionAccesoEndpoints
{
    private sealed record NuevaSolicitud(string? ObjetivoEmisor, string? ObjetivoSujeto,
        string? Operacion, string? Motivo, string? Rol = null, Guid? DependenciaId = null,
        bool? PermisoPei = null, bool? PermisoPoa = null, bool? SoloLectura = null, string? Responsabilidad = null);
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
        // Incluye identidades del directorio aún sin membresía y cuentas anteriores al directorio.
        const string sql = """
            SELECT emisor,sujeto,m.rol,coalesce(m.activa,false),l.nombre,l.cargo,m.dependencia_id,
                   m.permiso_pei,m.permiso_poa,m.solo_lectura,m.responsabilidad,l.dependencia_id,
                   coalesce(l.activo AND d.activa,NOT coalesce(m.desde_directorio,false)) AS vigente
            FROM sisplan.membresia m FULL JOIN sisplan.directorio_laboral l USING(institucion_id,emisor,sujeto)
            LEFT JOIN sisplan.dependencia d ON d.institucion_id=l.institucion_id AND d.id=l.dependencia_id
            WHERE coalesce(m.institucion_id,l.institucion_id)=sisplan.institucion_actual()
              AND m.rol IS DISTINCT FROM 'SuperAdministrador'
              AND (emisor,sujeto)<>(current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'))
              AND (m.rol IS NOT NULL OR (l.activo AND d.activa))
            ORDER BY l.nombre,sujeto,emisor;
            """;
        await using var command = sesion.CreateCommand(sql);
        var miembros = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            miembros.Add(new {
                emisor=reader.GetString(0), sujeto=reader.GetString(1), rol=Texto(reader,2), activa=reader.GetBoolean(3),
                nombre=Texto(reader,4), cargo=Texto(reader,5), dependenciaId=Id(reader,6), permisoPei=Opcion(reader,7),
                permisoPoa=Opcion(reader,8), soloLectura=Opcion(reader,9), responsabilidad=Texto(reader,10),
                dependenciaLaboralId=Id(reader,11), vinculoVigente=reader.GetBoolean(12)
            });
        return Results.Ok(miembros);
    }

    private static string? Texto(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);
    private static Guid? Id(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetGuid(i);
    private static bool? Opcion(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetBoolean(i);

    private static async Task<IResult> SolicitudesAsync(int? pagina, HttpResponse response, SesionInstitucional sesion, CancellationToken ct)
    {
        const int porPagina = 25;
        if (pagina is < 1)
            return Results.Problem(statusCode: 422, title: "El número de página debe ser positivo.");
        const string sql = """
            SELECT s.id,s.solicitante_emisor,s.solicitante_sujeto,s.objetivo_emisor,s.objetivo_sujeto,
                   s.operacion,s.estado,s.motivo,s.observacion,s.creada_en,s.decidida_en,s.decision_emisor,
                   s.decision_sujeto,s.rol,s.dependencia_id,d.nombre,s.permiso_pei,s.permiso_poa,s.solo_lectura,
                   s.responsabilidad,l.nombre,s.perfil_anterior->>'rol',s.perfil_anterior->>'dependencia_id'
            FROM sisplan.solicitud_acceso s
            LEFT JOIN sisplan.dependencia d ON d.institucion_id=s.institucion_id AND d.id=s.dependencia_id
            LEFT JOIN sisplan.directorio_laboral l
              ON (l.institucion_id,l.emisor,l.sujeto)=(s.institucion_id,s.objetivo_emisor,s.objetivo_sujeto)
            WHERE s.institucion_id=sisplan.institucion_actual()
            ORDER BY (s.estado='pendiente') DESC,s.creada_en DESC,s.id DESC LIMIT @limite OFFSET @inicio;
            """;
        await using var command = sesion.CreateCommand(sql);
        command.Parameters.AddWithValue("limite", porPagina + 1);
        command.Parameters.AddWithValue("inicio", ((pagina ?? 1) - 1L) * porPagina);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var solicitudes = new List<object>();
        while (await reader.ReadAsync(ct))
        {
            if (solicitudes.Count == porPagina)
            {
                response.Headers["X-Hay-Mas"] = "true";
                break;
            }
            solicitudes.Add(new {
                id=reader.GetGuid(0), solicitanteEmisor=reader.GetString(1), solicitanteSujeto=reader.GetString(2),
                objetivoEmisor=reader.GetString(3), objetivoSujeto=reader.GetString(4), operacion=reader.GetString(5),
                estado=reader.GetString(6), motivo=reader.GetString(7), observacion=Texto(reader,8), creadaEn=reader.GetDateTime(9),
                decididaEn=reader.IsDBNull(10) ? null : (DateTime?)reader.GetDateTime(10),
                decisionEmisor=Texto(reader,11), decisionSujeto=Texto(reader,12), rol=Texto(reader,13),
                dependenciaId=Id(reader,14), dependencia=Texto(reader,15), permisoPei=Opcion(reader,16),
                permisoPoa=Opcion(reader,17), soloLectura=Opcion(reader,18), responsabilidad=Texto(reader,19),
                nombre=Texto(reader,20), rolAnterior=Texto(reader,21), dependenciaAnteriorId=Texto(reader,22)
            });
        }
        return Results.Ok(solicitudes);
    }

    private static async Task<IResult> SolicitarAsync(NuevaSolicitud? input, SesionInstitucional sesion, CancellationToken ct)
    {
        if (input is null || string.IsNullOrWhiteSpace(input.ObjetivoEmisor) || input.ObjetivoEmisor.Length > 500
            || string.IsNullOrWhiteSpace(input.ObjetivoSujeto) || input.ObjetivoSujeto.Length > 500
            || input.Operacion is not ("deshabilitar" or "reactivar" or "asignar" or "modificar")
            || string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Trim().Length > 1000
            || new[] { input.ObjetivoEmisor, input.ObjetivoSujeto, input.Motivo, input.Rol, input.Responsabilidad }
                .Any(value => value?.Contains('\0') == true))
            return Results.Problem(statusCode: 422, title: "Indica una cuenta institucional, una acción y un motivo de hasta 1000 caracteres.");
        if ((sesion.Emisor, sesion.Sujeto) == (input.ObjetivoEmisor, input.ObjetivoSujeto))
            return Results.Problem(statusCode: 422, title: "No puedes solicitar cambios sobre tu propia cuenta.");

        await using var command = sesion.CreateCommand("""
            INSERT INTO sisplan.solicitud_acceso(solicitante_emisor,solicitante_sujeto,
                objetivo_emisor,objetivo_sujeto,operacion,motivo,rol,dependencia_id,
                permiso_pei,permiso_poa,solo_lectura,responsabilidad)
            VALUES (@emisor,@sujeto,@objetivo_emisor,@objetivo_sujeto,@operacion,@motivo,@rol,@area,
                    @pei,@poa,@lectura,@responsabilidad)
            RETURNING id;
            """);
        command.Parameters.AddWithValue("emisor", sesion.Emisor);
        command.Parameters.AddWithValue("sujeto", sesion.Sujeto);
        command.Parameters.AddWithValue("objetivo_emisor", input.ObjetivoEmisor);
        command.Parameters.AddWithValue("objetivo_sujeto", input.ObjetivoSujeto);
        command.Parameters.AddWithValue("operacion", input.Operacion);
        command.Parameters.AddWithValue("motivo", input.Motivo.Trim());
        command.Parameters.AddWithValue("rol", NpgsqlDbType.Text, (object?)input.Rol ?? DBNull.Value);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)input.DependenciaId ?? DBNull.Value);
        command.Parameters.AddWithValue("pei", NpgsqlDbType.Boolean, (object?)input.PermisoPei ?? DBNull.Value);
        command.Parameters.AddWithValue("poa", NpgsqlDbType.Boolean, (object?)input.PermisoPoa ?? DBNull.Value);
        command.Parameters.AddWithValue("lectura", NpgsqlDbType.Boolean, (object?)input.SoloLectura ?? DBNull.Value);
        command.Parameters.AddWithValue("responsabilidad", NpgsqlDbType.Text, (object?)input.Responsabilidad?.Trim() ?? DBNull.Value);
        try
        {
            var id = (Guid)(await command.ExecuteScalarAsync(ct))!;
            return Results.Created($"/api/v1/administracion/accesos/solicitudes/{id:D}", new { id });
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Results.Problem(statusCode: 409, title: "La cuenta ya tiene una solicitud pendiente.");
        }
        catch (PostgresException error) when (error.SqlState == "P0066")
        {
            return Results.Problem(statusCode: 404, title: "La persona, el estado o el ámbito no están disponibles.");
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.CheckViolation)
        {
            return Results.Problem(statusCode: 422, title: "Revisa el rol, el ámbito, los permisos y la responsabilidad.");
        }
    }

    private static async Task<IResult> DecidirAsync(Guid id, DecisionSolicitud? input,
        SesionInstitucional sesion, CancellationToken ct)
    {
        if (input?.Aprobar is null || input.Observacion?.Length > 1000 || input.Observacion?.Contains('\0') == true)
            return Results.Problem(statusCode: 422, title: "Indica aprobar o rechazar y una observación de hasta 1000 caracteres.");

        // El disparador de 0067 revalida la identidad y aplica el perfil en la misma transacción.
        await using var command = sesion.CreateCommand("""
            UPDATE sisplan.solicitud_acceso SET estado=@estado, decision_emisor=@emisor,
                decision_sujeto=@sujeto, observacion=@observacion, decidida_en=clock_timestamp()
            WHERE institucion_id=sisplan.institucion_actual() AND id=@id AND estado='pendiente'
            RETURNING id;
            """);
        var estado = input.Aprobar.Value ? "aprobada" : "rechazada";
        command.Parameters.AddWithValue("estado", estado);
        command.Parameters.AddWithValue("emisor", sesion.Emisor);
        command.Parameters.AddWithValue("sujeto", sesion.Sujeto);
        command.Parameters.AddWithValue("observacion", NpgsqlDbType.Text, (object?)input.Observacion?.Trim() ?? DBNull.Value);
        command.Parameters.AddWithValue("id", id);
        try
        {
            if (await command.ExecuteScalarAsync(ct) is not Guid)
                return Results.Problem(statusCode: 404, title: "No hay una solicitud pendiente con ese identificador.");
            return Results.Ok(new { id, estado, accesoActualizado = input.Aprobar.Value });
        }
        catch (PostgresException error) when (error.SqlState is "P0066" or PostgresErrorCodes.UniqueViolation)
        {
            return Results.Problem(statusCode: 409, title: "La situación de la cuenta cambió. Rechaza la solicitud y revisa el perfil.");
        }
    }
}
