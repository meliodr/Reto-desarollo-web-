using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-033: descarte de un producto aprobado con respaldo de la decisión institucional.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record DiscardEvidence(string? Tipo, string? Referencia, byte[]? Archivo);
    private sealed record DiscardInput(Guid ProductoId, DateOnly? Ventana, string? Motivo, DiscardEvidence? Evidencia);
    private sealed record DiscardDecision(string? Accion, string? Motivo);

    internal static void MapDescartes(RouteGroupBuilder plans)
    {
        plans.MapGet("/descartes", ListDiscardsAsync);
        plans.MapGet("/descartes/{descarte:guid}/archivo", DiscardFileAsync);
        plans.MapPost("/descartes", RequestDiscardAsync).WithMetadata(LimiteCarga.Adjunto).RequireAuthorization("FormularPoa");
        plans.MapPost("/descartes/{descarte:guid}/retiro", WithdrawDiscardAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/descartes/{descarte:guid}/decision", DecideDiscardAsync).RequireAuthorization("CerrarPoa");
    }

    private static async Task<IResult> ListDiscardsAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            SELECT d.id, d.producto_id, v.contenido->>'nombre', d.version_base, v.numero, d.ventana, d.motivo, d.evidencia_tipo,
                   d.evidencia_referencia, EXISTS (SELECT FROM sisplan.poa_descarte_archivo f WHERE f.descarte_id = d.id),
                   d.resumen::text, d.estado, d.emisor, d.sujeto,
                   d.emisor = current_setting('sisplan.emisor') AND d.sujeto = current_setting('sisplan.sujeto'),
                   d.presentada_en, d.actualizada_en, d.decisiones::text, d.version_poa
            FROM sisplan.poa_descarte d JOIN sisplan.poa_producto_version v ON v.id = d.version_base
            WHERE d.poa_id = @id ORDER BY d.presentada_en DESC, d.id
            """);
        command.Parameters.AddWithValue("id", id);
        var items = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            items.Add(new
            {
                id = reader.GetGuid(0), productoId = reader.GetGuid(1), producto = reader.GetString(2),
                versionBase = new { id = reader.GetGuid(3), numero = reader.GetInt32(4) }, ventana = reader.GetFieldValue<DateOnly>(5),
                motivo = reader.GetString(6),
                evidencia = new { tipo = reader.GetString(7), referencia = reader.GetString(8), tieneArchivo = reader.GetBoolean(9) },
                resumen = JsonDocument.Parse(reader.GetString(10)).RootElement.Clone(), estado = reader.GetString(11),
                solicitante = new { emisor = reader.GetString(12), sujeto = reader.GetString(13) }, propia = reader.GetBoolean(14),
                presentadaEn = reader.GetDateTime(15), actualizadaEn = reader.GetDateTime(16),
                decisiones = JsonDocument.Parse(reader.GetString(17)).RootElement.Clone(),
                versionPoa = reader.IsDBNull(18) ? (Guid?)null : reader.GetGuid(18),
            });
        return Results.Ok(items);
    }

    private static async Task<IResult> DiscardFileAsync(Guid id, Guid descarte, HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            SELECT f.contenido, d.evidencia_tipo FROM sisplan.poa_descarte_archivo f JOIN sisplan.poa_descarte d ON d.id = f.descarte_id
            WHERE d.poa_id = @id AND d.id = @descarte
            """);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("descarte", descarte);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return Results.Problem(statusCode: 404, title: "El descarte no tiene un archivo adjunto en este ámbito.");
        response.Headers.CacheControl = "private, no-store";
        return Results.File(reader.GetFieldValue<byte[]>(0), "application/octet-stream", $"descarte-{descarte}.{reader.GetString(1)}");
    }

    private static async Task<IResult> RequestDiscardAsync(Guid id, DiscardInput input, SesionInstitucional source, CancellationToken ct)
    {
        if (input.Motivo?.Trim() is not { Length: > 0 and <= 1000 } motivo || motivo.Contains('\0'))
            return FieldError("motivo", "Indica el motivo del descarte en hasta 1000 caracteres.");
        if (input.Ventana is not { } window || window != Quarter(window))
            return FieldError("ventana", "Indica el primer día del trimestre de la ventana.");
        var tipo = input.Evidencia?.Tipo?.Trim().ToLowerInvariant();
        var referencia = input.Evidencia?.Referencia?.Trim();
        if (tipo is not ("pdf" or "excel" or "imagen" or "acta" or "contrato" or "url") || referencia is not { Length: > 0 and <= 2048 } || referencia.Contains('\0'))
            return FieldError("evidencia", "Adjunta la evidencia de la decisión institucional: tipo y referencia.");
        if (input.Evidencia!.Archivo is { Length: 0 or > LimiteCarga.MaxAdjunto } || (input.Evidencia.Archivo is not null && tipo == "url"))
            return FieldError("evidencia", "El archivo debe tener entre 1 byte y 5 MiB; una URL no admite adjunto.");

        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, true, ct);
        if (plan is null) return MissingPlan();
        if (plan.Estado is not ("publicado" or "en_ejecucion")) return Conflict("Solo se descarta un producto de un POA publicado.");
        if (window.Year != plan.Anio) return FieldError("ventana", "La ventana debe pertenecer al año del POA.");
        await using var command = new NpgsqlCommand($"""
            SELECT v.id, v.contenido->>'nombre'
            FROM (SELECT composiciones FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1) o
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(o.composiciones) AND cp.producto_id=@producto
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id;
            SELECT sisplan.ventana_abierta(@ventana, true)
                AND NOT EXISTS (SELECT FROM sisplan.poa_cierre WHERE poa_id=@id AND periodo=@ventana);
            SELECT EXISTS (SELECT FROM sisplan.poa_descarte WHERE producto_id=@producto AND estado='presentada')
                OR EXISTS (SELECT FROM sisplan.poa_modificacion WHERE producto_id=@producto AND estado IN {Pending})
                OR EXISTS (SELECT FROM sisplan.poa_participacion_cambio WHERE producto_id=@producto AND estado='presentada')
                OR EXISTS (SELECT FROM sisplan.poa_reprogramacion WHERE producto_id=@producto AND estado IN ('solicitada','remitida','aprobada'));
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("producto", input.ProductoId);
        command.Parameters.AddWithValue("ventana", window);
        Guid version; bool open, pending;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Results.Problem(statusCode: 404, title: "El producto no tiene una versión oficial vigente en este POA.");
            version = reader.GetGuid(0);
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct); open = reader.GetBoolean(0);
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct); pending = reader.GetBoolean(0);
        }
        if (!open) return Conflict("La ventana de solicitudes de ese trimestre no está abierta.");
        if (pending) return Conflict("El producto tiene otra solicitud de cambio en trámite; resuélvela antes de pedir el descarte.");

        // Resumen calculado por el sistema sobre la versión base: ejecución reconocida o en revisión y lo pendiente.
        command.CommandText = """
            WITH actividades AS (
                SELECT (x->>'id')::uuid id, x->>'nombre' nombre, x->>'unidad' unidad, (x->>'meta')::numeric meta,
                       coalesce((SELECT sum(s.reconocido) FROM sisplan.poa_saldo_mes s WHERE s.poa_id=@id AND s.producto_version_id=@version AND s.actividad_id=(x->>'id')::uuid), 0) reconocido,
                       coalesce((SELECT sum(s.reservado) FROM sisplan.poa_saldo_mes s WHERE s.poa_id=@id AND s.producto_version_id=@version AND s.actividad_id=(x->>'id')::uuid), 0) reservado
                FROM sisplan.poa_producto_version v CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') x WHERE v.id=@version)
            INSERT INTO sisplan.poa_descarte(id, poa_id, producto_id, version_base, ventana, motivo, evidencia_tipo, evidencia_referencia, resumen)
            SELECT @descarte, @id, @producto, @version, @ventana, @motivo, @tipo, @referencia, jsonb_build_object(
                'actividades', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'unidad', a.unidad, 'meta', a.meta,
                    'reconocido', a.reconocido, 'enRevision', a.reservado, 'pendiente', greatest(0, a.meta - a.reconocido - a.reservado),
                    'situacion', CASE WHEN a.reconocido + a.reservado = 0 THEN 'sin_ejecucion' WHEN a.meta - a.reconocido - a.reservado > 0
                        THEN 'parcial' ELSE 'ejecutada' END) ORDER BY a.nombre, a.id) FILTER (WHERE a.id IS NOT NULL), '[]'::jsonb),
                'metasAfectadas', coalesce((SELECT jsonb_object_agg(unidad, pendiente) FROM (
                    SELECT a2.unidad, sum(greatest(0, a2.meta - a2.reconocido - a2.reservado)) pendiente FROM actividades a2 GROUP BY a2.unidad) t), '{}'::jsonb))
            FROM (SELECT 1) uno LEFT JOIN actividades a ON true;
            """;
        var created = Guid.NewGuid();
        command.Parameters.AddWithValue("descarte", created);
        command.Parameters.AddWithValue("version", version);
        command.Parameters.AddWithValue("motivo", motivo);
        command.Parameters.AddWithValue("tipo", tipo);
        command.Parameters.AddWithValue("referencia", referencia);
        try
        {
            await command.ExecuteNonQueryAsync(ct);
            if (input.Evidencia.Archivo is { } archivo)
            {
                command.CommandText = "INSERT INTO sisplan.poa_descarte_archivo(descarte_id, contenido) VALUES (@descarte, @contenido)";
                command.Parameters.AddWithValue("contenido", NpgsqlDbType.Bytea, archivo);
                await command.ExecuteNonQueryAsync(ct);
            }
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict("El producto ya tiene un descarte en trámite.");
        }
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/poas/{id}/descartes/{created}", new { id = created, estado = "presentada", versionBase = version });
    }

    private static async Task<IResult> WithdrawDiscardAsync(Guid id, Guid descarte, SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            UPDATE sisplan.poa_descarte SET estado='retirada', actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado','retirada','fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
            WHERE id=@descarte AND poa_id=@id AND estado='presentada'
              AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
            """);
        command.Parameters.AddWithValue("descarte", descarte);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteNonQueryAsync(ct) == 1
            ? Results.Ok(new { id = descarte, estado = "retirada" })
            : Conflict("Solo quien lo presentó puede retirar un descarte que aún no se resolvió.");
    }

    private static async Task<IResult> DecideDiscardAsync(Guid id, Guid descarte, DiscardDecision input, SesionInstitucional source, CancellationToken ct)
    {
        var motivo = input.Motivo?.Trim();
        if (input.Accion is not ("aplicar" or "rechazar")) return FieldError("accion", "Elige aplicar o rechazar.");
        if (motivo is { Length: > 1000 } || motivo?.Contains('\0') == true || (input.Accion == "rechazar" && string.IsNullOrEmpty(motivo)))
            return FieldError("motivo", "Indica el motivo del rechazo en hasta 1000 caracteres.");
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, true, ct);
        if (plan is null) return MissingPlan();
        await using var command = new NpgsqlCommand("""
            SELECT producto_id, version_base FROM sisplan.poa_descarte WHERE id=@descarte AND poa_id=@id AND estado='presentada' FOR UPDATE
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("descarte", descarte);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)motivo ?? DBNull.Value);
        Guid product, requestedBase;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Conflict("El descarte ya se resolvió o fue retirado.");
            product = reader.GetGuid(0); requestedBase = reader.GetGuid(1);
        }
        command.Parameters.AddWithValue("producto", product);
        command.Parameters.AddWithValue("base", requestedBase);
        if (input.Accion == "rechazar")
        {
            command.CommandText = """
                UPDATE sisplan.poa_descarte SET estado='rechazada', actualizada_en=clock_timestamp(),
                    decisiones=decisiones || jsonb_build_object('estado','rechazada','motivo',@motivo,'fecha',clock_timestamp(),
                        'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
                WHERE id=@descarte
                """;
            await command.ExecuteNonQueryAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new { id = descarte, estado = "rechazada" });
        }

        // La versión oficial nueva conserva los demás productos del área y deja fuera solo el descartado (RF-031).
        command.CommandText = """
            WITH base AS (
                SELECT c.id AS composicion, c.dependencia_id
                FROM (SELECT * FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1) o
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id = ANY(o.composiciones) AND cp.version_id=@base
                JOIN sisplan.poa_composicion_area c ON c.id = cp.composicion_id
            ), composicion AS (
                INSERT INTO sisplan.poa_composicion_area(id, poa_id, dependencia_id, estado, decision)
                SELECT @composicion, @id, b.dependencia_id, 'publicada', coalesce(@motivo, 'Descarte de producto aplicado') FROM base b RETURNING id
            )
            SELECT b.composicion FROM base b CROSS JOIN composicion;
            """;
        var composition = Guid.NewGuid();
        command.Parameters.AddWithValue("composicion", composition);
        if (await command.ExecuteScalarAsync(ct) is not Guid previous)
            return Conflict("La versión del producto cambió después de presentar el descarte. Retíralo y preséntalo de nuevo.");
        command.Parameters.AddWithValue("anterior", previous);
        command.CommandText = """
            INSERT INTO sisplan.poa_composicion_producto(institucion_id, composicion_id, producto_id, version_id)
            SELECT cp.institucion_id, @composicion, cp.producto_id, cp.version_id
            FROM sisplan.poa_composicion_producto cp WHERE cp.composicion_id=@anterior AND cp.producto_id<>@producto;

            UPDATE sisplan.poa_producto_flujo SET estado='descartado', motivo=coalesce(@motivo, 'Descarte de producto aplicado'), revision=revision+1
            WHERE poa_id=@id AND producto_id=@producto AND estado='aprobado_tecnico';

            WITH oficial AS (
                INSERT INTO sisplan.poa_version_oficial(id, poa_id, numero, composiciones)
                SELECT gen_random_uuid(), poa_id, numero + 1, array_replace(composiciones, @anterior, @composicion)
                FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1 RETURNING id)
            UPDATE sisplan.poa_descarte SET estado='aplicada', version_poa=o.id, actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado','aplicada','motivo',@motivo,'fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),'versionPoa',o.id)
            FROM oficial o WHERE poa_descarte.id=@descarte
            RETURNING o.id;
            """;
        if (await command.ExecuteScalarAsync(ct) is not Guid official)
            return Conflict("No se pudo registrar la versión oficial nueva.");
        await tx.CommitAsync(ct);
        return Results.Ok(new { id = descarte, estado = "aplicada", versionPoa = official });
    }
}
