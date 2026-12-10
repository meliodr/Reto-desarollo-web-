using System.Globalization;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record AvanceInput(DateOnly? Fecha, string? Cantidad, string? EvidenciaUrl);
    private sealed record Avance(Guid Id, Guid ActividadId, DateOnly Fecha, string Cantidad, string? EvidenciaUrl);

    private static async Task<IResult> ListarAvancesAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT v.id, v.actividad_id, v.fecha, v.cantidad, v.evidencia_url FROM sisplan.poa p
            LEFT JOIN sisplan.poa_avance v ON v.poa_id=p.id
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
                    reader.IsDBNull(4) ? null : reader.GetString(4)));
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

        cmd.CommandText = """
            INSERT INTO sisplan.poa_avance(poa_id, actividad_id, id, fecha, cantidad, evidencia_url)
            VALUES (@poa,@actividad,@avance,@fecha,@cantidad,@evidencia) ON CONFLICT DO NOTHING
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
                    AND evidencia_url IS NOT DISTINCT FROM @evidencia
                    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'))
                """;
            if (await cmd.ExecuteScalarAsync(ct) is not true)
                return Conflict("Ese identificador ya corresponde a otro avance.");
        }
        await tx.CommitAsync(ct);
        return Results.Json(new Avance(avanceId, activityId, fecha, cantidad.ToString("0.0000", CultureInfo.InvariantCulture), evidencia),
            statusCode: created ? 201 : 200);
    }
}
