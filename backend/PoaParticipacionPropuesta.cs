using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-019: propuesta inicial de involucrados. La propuesta se registra con el producto en borrador
// u observado, el Director de Área la autoriza al elevar y la participación se crea con la versión aprobada.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record ParticipationInput(Guid ActividadId, string? Emisor, string? Sujeto, string? Responsabilidad,
        bool Avanzar, bool Evidenciar);
    private sealed record Participation(Guid Id, Guid ActividadId, Responsable Persona, string Responsabilidad,
        bool Avanzar, bool Evidenciar, string Estado, string PropuestaPor, DateTime PropuestaEn,
        string? DecididaPor, DateTime? DecididaEn);

    private const string ParticipationsSql = """
        SELECT id, actividad_id, emisor, sujeto, responsabilidad, avanzar, evidenciar, estado,
               propuesta_por, propuesta_en, decidida_por, decidida_en
        FROM sisplan.poa_participacion_propuesta WHERE poa_id=@id ORDER BY propuesta_en, id;
        SELECT emisor, sujeto FROM sisplan.involucrados_poa();
        """;

    private static Participation ReadParticipation(NpgsqlDataReader reader) => new(
        reader.GetGuid(0), reader.GetGuid(1), new(reader.GetString(2), reader.GetString(3)), reader.GetString(4),
        reader.GetBoolean(5), reader.GetBoolean(6), reader.GetString(7), reader.GetString(8), reader.GetDateTime(9),
        reader.IsDBNull(10) ? null : reader.GetString(10), reader.IsDBNull(11) ? null : reader.GetDateTime(11));

    private static async Task<IResult> ProposeParticipationAsync(Guid id, ParticipationInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (input.Emisor is not { Length: > 0 and <= 2048 } emisor || input.Sujeto is not { Length: > 0 and <= 255 } sujeto
            || emisor.Contains('\0') || sujeto.Contains('\0'))
            return FieldError("persona", "Selecciona una persona con acceso de Involucrado.");
        if (input.Responsabilidad?.Trim() is not { Length: > 0 and <= 500 } responsabilidad || responsabilidad.Contains('\0'))
            return FieldError("responsabilidad", "Describe la responsabilidad en hasta 500 caracteres.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("Los involucrados se proponen durante la formulación del POA.");

        await using var command = new NpgsqlCommand("""
            SELECT coalesce(f.estado,'borrador') FROM sisplan.poa_actividad a
            LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id=a.producto_id AND f.poa_id=a.poa_id
            WHERE a.id=@actividad AND a.poa_id=@id;
            SELECT EXISTS(SELECT FROM sisplan.involucrados_poa() WHERE emisor=@emisor AND sujeto=@sujeto);
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_propuesta WHERE actividad_id=@actividad
                AND emisor=@emisor AND sujeto=@sujeto AND estado<>'retirada');
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("actividad", input.ActividadId);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("emisor", emisor);
        command.Parameters.AddWithValue("sujeto", sujeto);
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct))
                return Results.Problem(statusCode: 404, title: "La actividad no está disponible en este POA.");
            if (reader.GetString(0) is not ("borrador" or "observado"))
                return Conflict("Solo se proponen involucrados en productos en borrador u observados.");
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct);
            if (!reader.GetBoolean(0))
                return FieldError("persona", "La persona no tiene acceso activo de Involucrado en esta institución.");
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct);
            if (reader.GetBoolean(0))
                return Conflict("La persona ya tiene una propuesta vigente en esta actividad.");
        }

        var participation = Guid.NewGuid();
        command.CommandText = """
            INSERT INTO sisplan.poa_participacion_propuesta(id, poa_id, actividad_id, emisor, sujeto, responsabilidad, avanzar, evidenciar)
            VALUES (@propuesta, @id, @actividad, @emisor, @sujeto, @responsabilidad, @avanzar, @evidenciar)
            """;
        command.Parameters.AddWithValue("propuesta", participation);
        command.Parameters.AddWithValue("responsabilidad", responsabilidad);
        command.Parameters.AddWithValue("avanzar", input.Avanzar);
        command.Parameters.AddWithValue("evidenciar", input.Evidenciar);
        await command.ExecuteNonQueryAsync(ct);
        var updated = await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.Json(new { id = participation, actividadId = input.ActividadId, estado = "propuesta" }, statusCode: 201);
    }

    private static async Task<IResult> WithdrawParticipationAsync(Guid id, Guid participacion, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("Los involucrados se retiran durante la formulación del POA.");

        // Antes de la aprobación técnica la propuesta no surte efectos oficiales; después rige RF-020.
        await using var command = new NpgsqlCommand("""
            UPDATE sisplan.poa_participacion_propuesta pr SET estado='retirada', decidida_por=current_setting('sisplan.sujeto'),
                decidida_en=now(), revision=pr.revision+1
            FROM sisplan.poa_actividad a LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id=a.producto_id AND f.poa_id=a.poa_id
            WHERE pr.id=@propuesta AND pr.poa_id=@id AND a.id=pr.actividad_id AND pr.estado<>'retirada'
              AND coalesce(f.estado,'borrador') IN ('borrador','observado')
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("propuesta", participacion);
        command.Parameters.AddWithValue("id", id);
        if (await command.ExecuteNonQueryAsync(ct) == 0)
            return Conflict("La propuesta no se puede retirar: ya fue retirada o el producto no está en borrador u observado.");
        var updated = await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.Ok(new { id = participacion, estado = "retirada" });
    }

    // Al elevar, el Director de Área autoriza las propuestas del producto. Una persona sin acceso
    // activo bloquea la decisión en lugar de autorizarse en silencio.
    private static async Task<IResult?> AuthorizeParticipationsAsync(Guid poa, Guid producto, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_propuesta pr JOIN sisplan.poa_actividad a ON a.id=pr.actividad_id
                WHERE pr.poa_id=@poa AND a.producto_id=@producto AND pr.estado='propuesta'
                  AND NOT EXISTS (SELECT FROM sisplan.involucrados_poa() i WHERE i.emisor=pr.emisor AND i.sujeto=pr.sujeto))
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("poa", poa);
        cmd.Parameters.AddWithValue("producto", producto);
        if (await cmd.ExecuteScalarAsync(ct) is true)
            return Conflict("Una persona propuesta ya no tiene acceso activo de Involucrado. Pide retirar la propuesta antes de elevar.");
        cmd.CommandText = """
            UPDATE sisplan.poa_participacion_propuesta pr SET estado='autorizada', decidida_por=current_setting('sisplan.sujeto'),
                decidida_en=now(), revision=pr.revision+1
            FROM sisplan.poa_actividad a WHERE a.id=pr.actividad_id AND pr.poa_id=@poa AND a.producto_id=@producto AND pr.estado='propuesta'
            """;
        await cmd.ExecuteNonQueryAsync(ct);
        return null;
    }

    // La versión técnica recibe exactamente las asignaciones autorizadas del producto.
    private static async Task IncorporateParticipationsAsync(Guid poa, Guid producto, Guid version, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_participacion(actividad_id, version_id, emisor, sujeto, avanzar, evidenciar, responsabilidad)
            SELECT pr.actividad_id, @version, pr.emisor, pr.sujeto, pr.avanzar, pr.evidenciar, pr.responsabilidad
            FROM sisplan.poa_participacion_propuesta pr JOIN sisplan.poa_actividad a ON a.id=pr.actividad_id
            WHERE pr.poa_id=@poa AND a.producto_id=@producto AND pr.estado='autorizada'
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("poa", poa);
        cmd.Parameters.AddWithValue("producto", producto);
        cmd.Parameters.AddWithValue("version", NpgsqlDbType.Uuid, version);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
