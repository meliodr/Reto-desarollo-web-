using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-019: propuesta inicial de involucrados. La propuesta se registra con el producto en borrador
// u observado, el Director de Área la autoriza al elevar y la participación se crea con la versión aprobada.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record ParticipationInput(Guid ActividadId, string? Emisor, string? Sujeto, string? Responsabilidad,
        bool Avanzar, bool Evidenciar, Guid? UnidadOrigenId = null);
    private sealed record Conformity(string Estado, string Por, DateTime En, string? Motivo);
    private sealed record Participation(Guid Id, Guid ActividadId, Responsable Persona, string Responsabilidad,
        bool Avanzar, bool Evidenciar, string Estado, string PropuestaPor, DateTime PropuestaEn,
        string? DecididaPor, DateTime? DecididaEn, Guid? UnidadOrigenId, bool RequiereConformidad, Conformity? Conformidad);
    private sealed record Unit(Guid Id, string Nombre);

    private const string ParticipationsSql = """
        SELECT id, actividad_id, emisor, sujeto, responsabilidad, avanzar, evidenciar, estado,
               propuesta_por, propuesta_en, decidida_por, decidida_en, dependencia_origen,
               dependencia_origen IS DISTINCT FROM (
                   SELECT x.dependencia_id FROM sisplan.poa_actividad a JOIN sisplan.poa_producto x ON x.id=a.producto_id
                   WHERE a.id=pr.actividad_id AND x.poa_id=pr.poa_id) AND dependencia_origen IS NOT NULL,
               conformidad, conformidad_por, conformidad_en, conformidad_motivo
        FROM sisplan.poa_participacion_propuesta pr WHERE poa_id=@id ORDER BY propuesta_en, id;
        SELECT i.emisor, i.sujeto, e.nombre, e.dependencia_id
        FROM sisplan.involucrados_poa() i JOIN sisplan.empleados_poa() e USING(emisor,sujeto)
        ORDER BY e.nombre, i.emisor, i.sujeto;
        SELECT id, nombre FROM sisplan.unidades_activas();
        """ + ChangesSql;

    private static Participation ReadParticipation(NpgsqlDataReader reader) => new(
        reader.GetGuid(0), reader.GetGuid(1), new(reader.GetString(2), reader.GetString(3)), reader.GetString(4),
        reader.GetBoolean(5), reader.GetBoolean(6), reader.GetString(7), reader.GetString(8), reader.GetDateTime(9),
        reader.IsDBNull(10) ? null : reader.GetString(10), reader.IsDBNull(11) ? null : reader.GetDateTime(11),
        reader.IsDBNull(12) ? null : reader.GetGuid(12), reader.GetBoolean(13),
        reader.IsDBNull(14) ? null : new(reader.GetString(14), reader.GetString(15), reader.GetDateTime(16),
            reader.IsDBNull(17) ? null : reader.GetString(17)));

    private static async Task<IResult> ProposeParticipationAsync(Guid id, ParticipationInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (input.Emisor is not { Length: > 0 and <= 2048 } emisor || input.Sujeto is not { Length: > 0 and <= 255 } sujeto
            || emisor.Contains('\0') || sujeto.Contains('\0'))
            return FieldError("persona", "Selecciona una persona con acceso de Involucrado.");
        if (input.Responsabilidad?.Trim() is not { Length: > 0 and <= 500 } responsabilidad || responsabilidad.Contains('\0'))
            return FieldError("responsabilidad", "Describe la responsabilidad en hasta 500 caracteres.");
        if (input.UnidadOrigenId is not { } origen)
            return FieldError("unidadOrigenId", "Indica la unidad de procedencia de la persona.");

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
            SELECT EXISTS(SELECT FROM sisplan.involucrados_poa() i JOIN sisplan.empleados_poa() e USING(emisor,sujeto)
                WHERE i.emisor=@emisor AND i.sujeto=@sujeto AND (e.dependencia_id IS NULL OR e.dependencia_id=@origen));
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_propuesta WHERE actividad_id=@actividad
                AND emisor=@emisor AND sujeto=@sujeto AND estado<>'retirada');
            SELECT EXISTS(SELECT FROM sisplan.unidades_activas() WHERE id=@origen);
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("origen", origen);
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
                return FieldError("persona", "Verifica el acceso de Involucrado y la unidad de procedencia registrada.");
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct);
            if (reader.GetBoolean(0))
                return Conflict("La persona ya tiene una propuesta vigente en esta actividad.");
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct);
            if (!reader.GetBoolean(0))
                return FieldError("unidadOrigenId", "Elige una unidad activa de esta institución.");
        }

        var participation = Guid.NewGuid();
        command.CommandText = """
            INSERT INTO sisplan.poa_participacion_propuesta(id, poa_id, actividad_id, emisor, sujeto, responsabilidad, avanzar, evidenciar, dependencia_origen)
            VALUES (@propuesta, @id, @actividad, @emisor, @sujeto, @responsabilidad, @avanzar, @evidenciar, @origen)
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
    private static async Task<IResult?> ValidateParticipationsAsync(Guid poa, Guid producto, bool autorizar, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_propuesta pr JOIN sisplan.poa_actividad a ON a.id=pr.actividad_id
                WHERE pr.poa_id=@poa AND a.producto_id=@producto AND pr.estado<>'retirada'
                  AND NOT EXISTS (SELECT FROM sisplan.involucrados_poa() i JOIN sisplan.empleados_poa() e USING(emisor,sujeto)
                      WHERE i.emisor=pr.emisor AND i.sujeto=pr.sujeto
                        AND (e.dependencia_id IS NULL OR e.dependencia_id=pr.dependencia_origen)
                        AND EXISTS(SELECT FROM sisplan.unidades_activas() u WHERE u.id=pr.dependencia_origen)))
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("poa", poa);
        cmd.Parameters.AddWithValue("producto", producto);
        if (await cmd.ExecuteScalarAsync(ct) is true)
            return Conflict("Revisa el acceso y la unidad de procedencia de las personas propuestas antes de aprobar.");
        // RF-020: una persona de otra unidad requiere la conformidad de su Director antes de autorizarse.
        cmd.CommandText = """
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_propuesta pr JOIN sisplan.poa_actividad a ON a.id=pr.actividad_id
                JOIN sisplan.poa_producto p ON p.id=a.producto_id AND p.poa_id=pr.poa_id
                WHERE pr.poa_id=@poa AND a.producto_id=@producto AND pr.estado<>'retirada'
                  AND pr.dependencia_origen IS NOT NULL AND pr.dependencia_origen IS DISTINCT FROM p.dependencia_id
                  AND pr.conformidad IS DISTINCT FROM 'conforme')
            """;
        if (await cmd.ExecuteScalarAsync(ct) is true)
            return Conflict("Falta la conformidad de la unidad de procedencia de una persona propuesta, o fue denegada.");
        // La aprobación técnica comprueba de nuevo la vigencia, sin repetir la autorización de Área.
        if (!autorizar) return null;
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
