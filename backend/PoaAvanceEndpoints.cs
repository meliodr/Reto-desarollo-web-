using System.Globalization;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record AvanceInput(DateOnly? Fecha, string? Cantidad, string? EvidenciaUrl, Guid? CorrigeAvanceId);
    private sealed record RevisionAvanceInput(string? Estado, string? Motivo);
    private sealed record Avance(Guid Id, Guid ActividadId, DateOnly Fecha, string Cantidad, string? EvidenciaUrl,
        string Estado, string? Motivo, Guid? CorrigeAvanceId);

    private sealed record SeguimientoActividad(Guid ActividadId, string? Ejecutado, string? Cumplimiento, string Estado);

    private sealed record FilaInformePoa(string Producto, string Actividad, string Unidad, string Meta, SeguimientoActividad Resultado);

    private static async Task<IResult> ConsultarSeguimientoPoaAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        var filas = await LeerSeguimientoPoaAsync(id, source.Conexion, null, ct);
        return filas is null ? MissingPlan() : Results.Ok(filas.Select(fila => fila.Resultado));
    }

    private static async Task<List<FilaInformePoa>?> LeerSeguimientoPoaAsync(Guid id, NpgsqlConnection connection,
        NpgsqlTransaction? transaction, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("""
            SELECT a.id AS actividad_id,
                   CASE WHEN a.unidad <> 'porcentaje' THEN v.total::text END AS ejecutado,
                   CASE WHEN a.unidad <> 'porcentaje'
                       THEN (div(v.total * 10000, NULLIF(a.meta, 0)) * 0.01)::text END AS cumplimiento,
                   CASE WHEN a.meta = 0 THEN 'sin_base'
                        WHEN a.unidad = 'porcentaje' THEN 'metodo_pendiente'
                        WHEN v.total IS NULL THEN 'pendiente'
                        ELSE 'calculado' END AS estado, producto.nombre, a.nombre, a.unidad, a.meta::text
            FROM sisplan.poa p
            LEFT JOIN sisplan.poa_actividad a ON (a.institucion_id, a.poa_id) = (p.institucion_id, p.id)
                AND p.estado IN ('publicado', 'en_ejecucion', 'cerrado')
            LEFT JOIN sisplan.poa_producto producto ON (producto.institucion_id, producto.poa_id, producto.id)
                = (a.institucion_id, a.poa_id, a.producto_id)
            LEFT JOIN (
                SELECT v.institucion_id, v.actividad_id, sum(v.cantidad) AS total
                FROM sisplan.poa_avance v
                JOIN sisplan.poa_avance_revision r USING (institucion_id, poa_id, actividad_id, id)
                WHERE v.poa_id=@poa AND r.estado='validado'
                GROUP BY v.institucion_id, v.actividad_id
            ) v ON (v.institucion_id, v.actividad_id) = (a.institucion_id, a.id)
            WHERE p.id=@poa ORDER BY a.fecha_inicio, a.nombre, a.id
            """, connection, transaction);
        command.Parameters.AddWithValue("poa", id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;

        var filas = new List<FilaInformePoa>();
        do
        {
            if (reader.IsDBNull(0)) break;
            var resultado = new SeguimientoActividad(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2), reader.GetString(3));
            filas.Add(new(reader.GetString(4), reader.GetString(5), reader.GetString(6), reader.GetString(7), resultado));
        } while (await reader.ReadAsync(ct));
        return filas;
    }

    private static async Task<IResult> ListarAvancesAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT v.id, v.actividad_id, v.fecha, v.cantidad, v.evidencia_url,
                   coalesce(r.estado, 'pendiente'), r.motivo, v.corrige_avance_id FROM sisplan.poa p
            LEFT JOIN sisplan.poa_avance v ON v.poa_id=p.id
            LEFT JOIN sisplan.poa_avance_revision r ON (r.institucion_id,r.poa_id,r.actividad_id,r.id)
                = (v.institucion_id,v.poa_id,v.actividad_id,v.id)
            WHERE p.id=@poa ORDER BY v.fecha DESC, v.registrado_en DESC, v.id
            """, source.Conexion);
        cmd.Parameters.AddWithValue("poa", id);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return MissingPlan();
        var avances = new List<Avance>();
        if (!reader.IsDBNull(0))
        {
            do
            {
                avances.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetFieldValue<DateOnly>(2),
                    reader.GetDecimal(3).ToString("0.0000", CultureInfo.InvariantCulture),
                    reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5),
                    reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetGuid(7)));
            } while (await reader.ReadAsync(ct));
        }
        return Results.Ok(avances);
    }

    private static async Task<IResult> RegistrarAvanceAsync(Guid id, Guid activityId, Guid avanceId, AvanceInput input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.Rol != "ResponsableArea")
            return Results.Forbid();
        if (input.Fecha is not { } fecha)
            return FieldError("fecha", "Indica la fecha de ejecución.");
        if (input.Cantidad is not { Length: > 0 and <= 17 } valor || !Quantity().IsMatch(valor))
            return FieldError("cantidad", "Indica una cantidad no negativa con hasta cuatro decimales.");
        var evidencia = input.EvidenciaUrl?.Trim();
        if (evidencia is not null && (evidencia.Length > 2048 || evidencia.Any(char.IsWhiteSpace)
            || evidencia.Any(char.IsControl) || !evidencia.StartsWith("https://", StringComparison.Ordinal)
            || !Uri.TryCreate(evidencia, UriKind.Absolute, out var enlace) || enlace.Host.Length == 0
            || enlace.UserInfo.Length != 0))
            return FieldError("evidenciaUrl", "Indica una URL HTTPS sin credenciales de hasta 2.048 caracteres.");
        var cantidad = decimal.Parse(valor, CultureInfo.InvariantCulture);
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT p.estado, a.responsable_emisor, a.responsable_sujeto, a.fecha_inicio, a.fecha_fin
            FROM sisplan.poa_actividad a JOIN sisplan.poa p ON p.id=a.poa_id
            WHERE p.id=@poa AND a.id=@actividad FOR SHARE OF p, a
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("poa", id);
        cmd.Parameters.AddWithValue("actividad", activityId);
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Results.NotFound();
            if (reader.GetString(1) != source.Emisor || reader.GetString(2) != source.Sujeto)
                return Results.Forbid();
            if (reader.GetString(0) is not ("publicado" or "en_ejecucion"))
                return Conflict("El registro de avances requiere un POA publicado o en ejecución.");
            if (fecha < reader.GetFieldValue<DateOnly>(3) || fecha > reader.GetFieldValue<DateOnly>(4))
                return FieldError("fecha", "La fecha debe estar dentro del período de la actividad.");
        }

        cmd.Parameters.AddWithValue("original", NpgsqlDbType.Uuid, (object?)input.CorrigeAvanceId ?? DBNull.Value);
        if (input.CorrigeAvanceId is not null)
        {
            cmd.CommandText = """
                SELECT EXISTS(SELECT FROM sisplan.poa_avance_revision
                    WHERE poa_id=@poa AND actividad_id=@actividad AND id=@original AND estado='observado')
                """;
            if (await cmd.ExecuteScalarAsync(ct) is not true)
                return Conflict("Solo puedes corregir un avance observado de esta actividad.");
        }

        cmd.CommandText = """
            INSERT INTO sisplan.poa_avance(poa_id, actividad_id, id, fecha, cantidad, evidencia_url, corrige_avance_id)
            VALUES (@poa,@actividad,@avance,@fecha,@cantidad,@evidencia,@original) ON CONFLICT DO NOTHING
            """;
        cmd.Parameters.AddWithValue("avance", avanceId);
        cmd.Parameters.AddWithValue("fecha", fecha);
        cmd.Parameters.AddWithValue("cantidad", cantidad);
        cmd.Parameters.AddWithValue("evidencia", NpgsqlDbType.Text, (object?)evidencia ?? DBNull.Value);
        var created = await cmd.ExecuteNonQueryAsync(ct) == 1;
        if (!created)
        {
            cmd.CommandText = """
                SELECT EXISTS(SELECT FROM sisplan.poa_avance WHERE poa_id=@poa AND actividad_id=@actividad
                    AND id=@avance AND fecha=@fecha AND cantidad=@cantidad
                    AND evidencia_url IS NOT DISTINCT FROM @evidencia AND corrige_avance_id IS NOT DISTINCT FROM @original
                    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'))
                """;
            if (await cmd.ExecuteScalarAsync(ct) is not true)
                return Conflict("El avance ya tiene una corrección o el identificador corresponde a otro registro.");
        }
        cmd.CommandText = """
            SELECT estado, motivo FROM sisplan.poa_avance_revision WHERE poa_id=@poa AND actividad_id=@actividad AND id=@avance
            """;
        var estado = "pendiente";
        string? motivo = null;
        if (!created)
        {
            await using var revision = await cmd.ExecuteReaderAsync(ct);
            if (await revision.ReadAsync(ct))
            {
                estado = revision.GetString(0);
                motivo = revision.IsDBNull(1) ? null : revision.GetString(1);
            }
        }
        await tx.CommitAsync(ct);
        return Results.Json(new Avance(avanceId, activityId, fecha, cantidad.ToString("0.0000", CultureInfo.InvariantCulture), evidencia, estado, motivo, input.CorrigeAvanceId),
            statusCode: created ? 201 : 200);
    }

    private static async Task<IResult> RevisarAvanceAsync(Guid id, Guid activityId, Guid avanceId, RevisionAvanceInput input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.Rol != "DirectorArea") return Results.Forbid();
        if (input.Estado is not ("validado" or "observado"))
            return FieldError("estado", "Elige validar o devolver el avance.");
        var motivo = input.Motivo?.Trim();
        if (string.IsNullOrEmpty(motivo)) motivo = null;
        if ((input.Estado == "observado" && motivo is null) || motivo is { Length: > 1000 } || motivo?.Contains('\0') == true)
            return FieldError("motivo", "Para devolver el avance indica un motivo de hasta 1.000 caracteres.");

        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT p.estado, v.emisor, v.sujeto FROM sisplan.poa p JOIN sisplan.poa_avance v ON v.poa_id=p.id
            WHERE p.id=@poa AND v.actividad_id=@actividad AND v.id=@avance FOR SHARE OF p
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("poa", id);
        cmd.Parameters.AddWithValue("actividad", activityId);
        cmd.Parameters.AddWithValue("avance", avanceId);
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Results.NotFound();
            if (reader.GetString(1) == source.Emisor && reader.GetString(2) == source.Sujeto)
                return Results.Forbid();
            if (reader.GetString(0) is not ("publicado" or "en_ejecucion"))
                return Conflict("Se requiere un POA publicado o en ejecución.");
        }
        cmd.CommandText = """
            INSERT INTO sisplan.poa_avance_revision(poa_id,actividad_id,id,estado,motivo)
            VALUES (@poa,@actividad,@avance,@estado,@motivo) ON CONFLICT DO NOTHING
            """;
        cmd.Parameters.AddWithValue("estado", input.Estado);
        cmd.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)motivo ?? DBNull.Value);
        if (await cmd.ExecuteNonQueryAsync(ct) == 0)
        {
            cmd.CommandText = """
                SELECT EXISTS(SELECT FROM sisplan.poa_avance_revision WHERE poa_id=@poa AND actividad_id=@actividad
                    AND id=@avance AND estado=@estado AND motivo IS NOT DISTINCT FROM @motivo
                    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'))
                """;
            if (await cmd.ExecuteScalarAsync(ct) is not true)
                return Conflict("El avance ya tiene otra decisión registrada.");
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new { estado = input.Estado, motivo });
    }
}
