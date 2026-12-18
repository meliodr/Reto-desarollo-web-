using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-020: solicitud para agregar, sustituir o retirar un involucrado de un producto aprobado.
// Se aplica sobre la versión aprobada vigente cuando el Director de Área la autoriza. Si la persona
// procede de otra unidad, su Director registra antes la conformidad en la misma solicitud.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record ChangeInput(Guid ProductoId, string? Tipo, Responsable? Entrante, Responsable? Saliente,
        Guid? UnidadOrigenId, string? Responsabilidad, bool Avanzar, bool Evidenciar, Guid[]? Actividades, string? Justificacion);
    private sealed record ChangeDecisionInput(bool Aplicar, string? Motivo);
    private sealed record ConformityInput(bool Conforme, string? Motivo);

    private const string ChangesSql = """
        SELECT c.id, c.producto_id, c.version_id, c.tipo, c.entrante_emisor, c.entrante_sujeto, c.saliente_emisor, c.saliente_sujeto,
               c.dependencia_origen, c.dependencia_origen IS NOT NULL AND c.dependencia_origen IS DISTINCT FROM x.dependencia_id,
               c.responsabilidad, c.avanzar, c.evidenciar, c.actividades, c.justificacion, c.estado, c.solicitante, c.presentada_en,
               c.conformidad, c.conformidad_por, c.conformidad_en, c.conformidad_motivo, c.decidida_por, c.decidida_en, c.motivo
        FROM sisplan.poa_participacion_cambio c JOIN sisplan.poa_producto x ON x.id=c.producto_id AND x.poa_id=c.poa_id
        WHERE c.poa_id=@id ORDER BY c.presentada_en DESC, c.id;
        SELECT x.actividad_id, x.version_id, x.emisor, x.sujeto, x.avanzar, x.evidenciar, x.responsabilidad, x.activa
        FROM sisplan.poa_participacion x JOIN sisplan.poa_actividad a ON a.id=x.actividad_id
        WHERE a.poa_id=@id AND x.version_id=(SELECT v.id FROM sisplan.poa_producto_version v
            WHERE v.producto_id=a.producto_id AND v.poa_id=a.poa_id ORDER BY v.numero DESC LIMIT 1)
        ORDER BY x.actividad_id, x.sujeto;
        """;

    private static object ReadChange(NpgsqlDataReader r) => new
    {
        id = r.GetGuid(0), productoId = r.GetGuid(1), versionId = r.GetGuid(2), tipo = r.GetString(3),
        entrante = r.IsDBNull(5) ? null : new Responsable(r.GetString(4), r.GetString(5)),
        saliente = r.IsDBNull(7) ? null : new Responsable(r.GetString(6), r.GetString(7)),
        unidadOrigenId = r.IsDBNull(8) ? (Guid?)null : r.GetGuid(8), requiereConformidad = r.GetBoolean(9),
        responsabilidad = r.IsDBNull(10) ? null : r.GetString(10), avanzar = r.GetBoolean(11), evidenciar = r.GetBoolean(12),
        actividades = r.GetFieldValue<Guid[]>(13), justificacion = r.GetString(14), estado = r.GetString(15),
        solicitante = r.GetString(16), presentadaEn = r.GetDateTime(17),
        conformidad = r.IsDBNull(18) ? null : new Conformity(r.GetString(18), r.GetString(19), r.GetDateTime(20),
            r.IsDBNull(21) ? null : r.GetString(21)),
        decididaPor = r.IsDBNull(22) ? null : r.GetString(22),
        decididaEn = r.IsDBNull(23) ? (DateTime?)null : r.GetDateTime(23),
        motivo = r.IsDBNull(24) ? null : r.GetString(24),
    };

    private static object ReadCurrentParticipant(NpgsqlDataReader r) => new
    {
        actividadId = r.GetGuid(0), versionId = r.GetGuid(1), persona = new Responsable(r.GetString(2), r.GetString(3)),
        avanzar = r.GetBoolean(4), evidenciar = r.GetBoolean(5), responsabilidad = r.IsDBNull(6) ? null : r.GetString(6),
        activa = r.GetBoolean(7),
    };

    private static bool ValidPerson(Responsable? p) => p is { Emisor.Length: > 0 and <= 2048, Sujeto.Length: > 0 and <= 255 }
        && !p.Emisor.Contains('\0') && !p.Sujeto.Contains('\0');

    private static async Task<IResult> RequestChangeAsync(Guid id, ChangeInput input, SesionInstitucional source, CancellationToken ct)
    {
        if (input.Tipo is not ("agregar" or "sustituir" or "retirar"))
            return FieldError("tipo", "Elige agregar, sustituir o retirar.");
        var entra = input.Tipo != "retirar";
        var sale = input.Tipo != "agregar";
        if (entra ? !ValidPerson(input.Entrante) : input.Entrante is not null)
            return FieldError("entrante", entra ? "Selecciona la persona que se incorpora." : "Retirar no incorpora a otra persona.");
        if (sale ? !ValidPerson(input.Saliente) : input.Saliente is not null)
            return FieldError("saliente", sale ? "Selecciona la persona que deja de participar." : "Agregar no retira a otra persona.");
        var responsabilidad = input.Responsabilidad?.Trim();
        if (entra && (responsabilidad is not { Length: > 0 and <= 500 } || responsabilidad.Contains('\0')))
            return FieldError("responsabilidad", "Describe la responsabilidad propuesta en hasta 500 caracteres.");
        if (!entra && input.UnidadOrigenId is not null)
            return FieldError("unidadOrigenId", "Retirar no requiere una unidad de procedencia.");
        if (entra && input.UnidadOrigenId is null)
            return FieldError("unidadOrigenId", "Indica la unidad de procedencia de la persona.");
        if (input.Actividades is not { Length: > 0 and <= 200 } actividades || actividades.Distinct().Count() != actividades.Length)
            return FieldError("actividades", "Selecciona las actividades a las que se aplica el cambio.");
        if (input.Justificacion?.Trim() is not { Length: > 0 and <= 1000 } justificacion || justificacion.Contains('\0'))
            return FieldError("justificacion", "Justifica el cambio en hasta 1.000 caracteres.");
        if (entra && sale && input.Entrante == input.Saliente)
            return FieldError("entrante", "La persona que se incorpora debe ser distinta de la saliente.");

        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT x.nombre, coalesce(f.estado,'borrador'), v.id
            FROM sisplan.poa_producto x
            LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id=x.id AND f.poa_id=x.poa_id
            LEFT JOIN LATERAL (SELECT id FROM sisplan.poa_producto_version WHERE producto_id=x.id AND poa_id=x.poa_id
                ORDER BY numero DESC LIMIT 1) v ON true
            WHERE x.id=@producto AND x.poa_id=@id
            FOR UPDATE OF x
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("producto", input.ProductoId);
        cmd.Parameters.AddWithValue("id", id);
        string producto; Guid version;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct))
                return Results.Problem(statusCode: 404, title: "El producto no está disponible en este POA.");
            if (r.GetString(1) != "aprobado_tecnico" || r.IsDBNull(2))
                return Conflict("Los cambios de participantes se solicitan en productos aprobados; antes rige la propuesta inicial.");
            producto = r.GetString(0); version = r.GetGuid(2);
        }

        cmd.Parameters.AddWithValue("version", version);
        cmd.Parameters.AddWithValue("actividades", actividades);
        cmd.Parameters.AddWithValue("entra_emisor", NpgsqlDbType.Text, (object?)input.Entrante?.Emisor ?? DBNull.Value);
        cmd.Parameters.AddWithValue("entra_sujeto", NpgsqlDbType.Text, (object?)input.Entrante?.Sujeto ?? DBNull.Value);
        cmd.Parameters.AddWithValue("sale_emisor", NpgsqlDbType.Text, (object?)input.Saliente?.Emisor ?? DBNull.Value);
        cmd.Parameters.AddWithValue("sale_sujeto", NpgsqlDbType.Text, (object?)input.Saliente?.Sujeto ?? DBNull.Value);
        cmd.Parameters.AddWithValue("origen", NpgsqlDbType.Uuid, (object?)input.UnidadOrigenId ?? DBNull.Value);
        cmd.CommandText = """
            SELECT coalesce(jsonb_agg(item->>'nombre' ORDER BY item->>'nombre'),'[]'), count(*)
            FROM sisplan.poa_producto_version v CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') item
            WHERE v.id=@version AND (item->>'id')::uuid=ANY(@actividades);
            SELECT @entra_sujeto IS NULL OR EXISTS(SELECT FROM sisplan.involucrados_poa() i JOIN sisplan.empleados_poa() e USING(emisor,sujeto)
                WHERE i.emisor=@entra_emisor AND i.sujeto=@entra_sujeto AND (e.dependencia_id IS NULL OR e.dependencia_id=@origen));
            SELECT @origen IS NULL OR EXISTS(SELECT FROM sisplan.unidades_activas() WHERE id=@origen);
            SELECT @sale_sujeto IS NULL OR (SELECT count(*) FROM sisplan.poa_participacion WHERE version_id=@version AND activa
                AND emisor=@sale_emisor AND sujeto=@sale_sujeto AND actividad_id=ANY(@actividades))=cardinality(@actividades);
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion WHERE version_id=@version AND activa
                AND emisor=@entra_emisor AND sujeto=@entra_sujeto AND actividad_id=ANY(@actividades));
            SELECT EXISTS(SELECT FROM sisplan.poa_participacion_cambio c WHERE c.producto_id=@producto AND c.poa_id=@id AND c.estado='presentada'
                AND ((c.entrante_emisor, c.entrante_sujeto) IN ((@entra_emisor, @entra_sujeto), (@sale_emisor, @sale_sujeto))
                  OR (c.saliente_emisor, c.saliente_sujeto) IN ((@entra_emisor, @entra_sujeto), (@sale_emisor, @sale_sujeto))));
            """;
        string nombres;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            await r.ReadAsync(ct);
            nombres = r.GetString(0);
            if (r.GetInt64(1) != actividades.Length)
                return FieldError("actividades", "Todas las actividades deben pertenecer a la versión aprobada del producto.");
            await r.NextResultAsync(ct); await r.ReadAsync(ct);
            if (!r.GetBoolean(0)) return FieldError("entrante", "Verifica el acceso de Involucrado y la unidad de procedencia registrada.");
            await r.NextResultAsync(ct); await r.ReadAsync(ct);
            if (!r.GetBoolean(0)) return FieldError("unidadOrigenId", "Elige una unidad activa de esta institución.");
            await r.NextResultAsync(ct); await r.ReadAsync(ct);
            if (!r.GetBoolean(0)) return FieldError("saliente", "La persona saliente no participa en todas las actividades indicadas.");
            await r.NextResultAsync(ct); await r.ReadAsync(ct);
            if (r.GetBoolean(0)) return Conflict("La persona que se incorpora ya participa en alguna de las actividades.");
            await r.NextResultAsync(ct); await r.ReadAsync(ct);
            if (r.GetBoolean(0)) return Conflict("Ya hay una solicitud en trámite que afecta a esta persona en el producto.");
        }

        var cambio = Guid.NewGuid();
        cmd.Parameters.AddWithValue("cambio", cambio);
        cmd.Parameters.AddWithValue("tipo", input.Tipo);
        cmd.Parameters.AddWithValue("responsabilidad", NpgsqlDbType.Text, entra ? responsabilidad! : DBNull.Value);
        cmd.Parameters.AddWithValue("avanzar", entra && input.Avanzar);
        cmd.Parameters.AddWithValue("evidenciar", entra && input.Evidenciar);
        cmd.Parameters.AddWithValue("justificacion", justificacion);
        cmd.Parameters.AddWithValue("producto_nombre", producto);
        cmd.Parameters.AddWithValue("nombres", NpgsqlDbType.Jsonb, nombres);
        cmd.CommandText = """
            INSERT INTO sisplan.poa_participacion_cambio(id, poa_id, producto_id, version_id, tipo, entrante_emisor, entrante_sujeto,
                saliente_emisor, saliente_sujeto, dependencia_origen, responsabilidad, avanzar, evidenciar, actividades, justificacion, contexto)
            VALUES (@cambio, @id, @producto, @version, @tipo, @entra_emisor, @entra_sujeto, @sale_emisor, @sale_sujeto, @origen,
                @responsabilidad, @avanzar, @evidenciar, @actividades, @justificacion,
                jsonb_build_object('producto', @producto_nombre, 'actividades', @nombres))
            """;
        await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Json(new { id = cambio, estado = "presentada", versionId = version }, statusCode: 201);
    }

    private static async Task<IResult> WithdrawChangeAsync(Guid id, Guid cambio, SesionInstitucional source, CancellationToken ct)
    {
        // Solo el solicitante y antes de la resolución; la retirada no produce efectos oficiales.
        await using var cmd = source.CreateCommand("""
            UPDATE sisplan.poa_participacion_cambio SET estado='retirada', decidida_por=current_setting('sisplan.sujeto'), decidida_en=now()
            WHERE id=@cambio AND poa_id=@id AND estado='presentada' AND solicitante=current_setting('sisplan.sujeto')
            """);
        cmd.Parameters.AddWithValue("cambio", cambio);
        cmd.Parameters.AddWithValue("id", id);
        return await cmd.ExecuteNonQueryAsync(ct) == 1
            ? Results.Ok(new { id = cambio, estado = "retirada" })
            : Conflict("Solo quien presentó la solicitud puede retirarla mientras sigue en trámite.");
    }

    private static async Task<IResult> DecideChangeAsync(Guid id, Guid cambio, ChangeDecisionInput input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (input.Motivo is { Length: > 1000 } || input.Motivo?.Contains('\0') == true)
            return FieldError("motivo", "El motivo admite hasta 1.000 caracteres.");
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand(
            "SELECT EXISTS(SELECT FROM sisplan.poa_participacion_cambio WHERE id=@cambio AND poa_id=@id)", source.Conexion, tx);
        cmd.Parameters.AddWithValue("cambio", cambio);
        cmd.Parameters.AddWithValue("id", id);
        if (await cmd.ExecuteScalarAsync(ct) is not true)
            return Results.Problem(statusCode: 404, title: "La solicitud no está disponible en este ámbito.");
        cmd.CommandText = "SELECT sisplan.decidir_cambio_participacion(@cambio, @aplicar, @motivo)";
        cmd.Parameters.AddWithValue("aplicar", input.Aplicar);
        cmd.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)input.Motivo ?? DBNull.Value);
        var result = (string)(await cmd.ExecuteScalarAsync(ct))!;
        IResult response = result switch
        {
            "ok" => Results.Ok(new { id = cambio, estado = input.Aplicar ? "aplicada" : "rechazada" }),
            "no_encontrada" => Results.Problem(statusCode: 404, title: "La solicitud no está disponible en este ámbito."),
            "motivo" => FieldError("motivo", "Indica el motivo del rechazo."),
            "resuelta" => Conflict("La solicitud ya fue resuelta o retirada."),
            "conformidad" => Conflict("Falta la conformidad de la unidad de procedencia, o fue denegada."),
            "base_obsoleta" => Conflict("El producto tiene una versión posterior. El solicitante debe revisar y presentar de nuevo el cambio."),
            "sin_acceso" => Conflict("La persona que se incorpora ya no tiene acceso activo de Involucrado."),
            _ => Conflict("La participación cambió desde la solicitud. Revísala y preséntala de nuevo."),
        };
        if (result == "ok") await tx.CommitAsync(ct);
        return response;
    }

    private static async Task<IResult> PendingConformitiesAsync(SesionInstitucional source, HttpResponse response, CancellationToken ct)
    {
        response.Headers.CacheControl = "private, no-store";
        await using var cmd = source.CreateCommand("SELECT * FROM sisplan.conformidades_participacion()");
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var items = new List<object>();
        while (await r.ReadAsync(ct))
            items.Add(new
            {
                objeto = r.GetString(0), id = r.GetGuid(1), fecha = r.GetDateTime(2), anio = r.GetInt32(3), area = r.GetString(4),
                producto = r.GetString(5), actividades = r.IsDBNull(6) ? "" : r.GetString(6), tipo = r.GetString(7),
                persona = r.IsDBNull(8) ? null : r.GetString(8), saliente = r.IsDBNull(9) ? null : r.GetString(9),
                responsabilidad = r.IsDBNull(10) ? null : r.GetString(10), justificacion = r.IsDBNull(11) ? null : r.GetString(11),
            });
        return Results.Ok(items);
    }

    private static async Task<IResult> DecideConformityAsync(string objeto, Guid expediente, ConformityInput input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (objeto is not ("propuesta" or "cambio"))
            return Results.Problem(statusCode: 404, title: "El expediente no está disponible en este ámbito.");
        if (input.Motivo is { Length: > 1000 } || input.Motivo?.Contains('\0') == true)
            return FieldError("motivo", "El motivo admite hasta 1.000 caracteres.");
        await using var cmd = source.CreateCommand("SELECT sisplan.decidir_conformidad_participacion(@objeto, @expediente, @conforme, @motivo)");
        cmd.Parameters.AddWithValue("objeto", objeto);
        cmd.Parameters.AddWithValue("expediente", expediente);
        cmd.Parameters.AddWithValue("conforme", input.Conforme);
        cmd.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)input.Motivo ?? DBNull.Value);
        return (string)(await cmd.ExecuteScalarAsync(ct))! switch
        {
            "ok" => Results.Ok(new { id = expediente, conformidad = input.Conforme ? "conforme" : "denegada" }),
            "motivo" => FieldError("motivo", "Indica el motivo para denegar la conformidad."),
            _ => Results.Problem(statusCode: 404, title: "El expediente no está disponible en este ámbito o ya fue resuelto."),
        };
    }
}
