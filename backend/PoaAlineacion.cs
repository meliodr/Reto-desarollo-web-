using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

// RF-034/RF-035/RF-036: alineación de cada producto con un eje (y objetivo opcional) de la versión del PEI del POA.
// El sistema señala hallazgos y sugiere correspondencias; nunca las asigna. Planificación resuelve con constancia y la
// resolución no genera una versión oficial nueva del POA. Un POA autónomo no tiene alineación y no queda bloqueado.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record AlignmentLink(Guid? EjeId, Guid? ObjetivoId);
    private sealed record AlignmentResolution(string? Resolucion, string? Motivo, Guid? EjeId, Guid? ObjetivoId);

    private static readonly string[] Resolutions = ["equivalencia_confirmada", "corregido", "incompatible", "sin_correspondencia", "inaplicable"];

    internal static void MapAlineacion(RouteGroupBuilder plans)
    {
        plans.MapGet("/alineacion", ListAlignmentAsync);
        plans.MapPost("/alineacion/{producto:guid}/vinculo", LinkAlignmentAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/alineacion/{producto:guid}/resolucion", ResolveAlignmentAsync).RequireAuthorization("ResolverAlineacion");
    }

    private static async Task<IResult> ListAlignmentAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        if (!source.Activa!.Modulos.Pei) return Results.Forbid();
        Guid? version;
        await using (var plan = source.CreateCommand("SELECT pei_version_id FROM sisplan.poa WHERE id=@id"))
        {
            plan.Parameters.AddWithValue("id", id);
            var value = await plan.ExecuteScalarAsync(ct);
            if (value is null) return Results.NotFound();
            version = value is DBNull ? null : (Guid)value;
        }
        if (version is null) return Results.Ok(new { peiVersionId = (Guid?)null, ejes = Array.Empty<object>(), productos = Array.Empty<object>() });

        var ejes = new List<object>();
        await using (var axes = source.CreateCommand("""
            SELECT e.id, n.nombre, n.activo, row_number() OVER (ORDER BY e.creado_en, e.id)::integer,
                   coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nombre', o.nombre, 'activo', o.activo)
                             ORDER BY o.codigo, o.id) FROM sisplan.objetivo o WHERE o.eje_id = e.id), '[]')::text
            FROM sisplan.eje e
            CROSS JOIN LATERAL (SELECT v.nombre, v.activo FROM sisplan.eje_version v WHERE v.eje_id = e.id ORDER BY v.revision DESC LIMIT 1) n
            WHERE e.pei_version_id = @version ORDER BY e.creado_en, e.id
            """))
        {
            axes.Parameters.AddWithValue("version", version.Value);
            await using var reader = await axes.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                ejes.Add(new
                {
                    id = reader.GetGuid(0), nombre = reader.GetString(1), activo = reader.GetBoolean(2), orden = reader.GetInt32(3),
                    objetivos = JsonDocument.Parse(reader.GetString(4)).RootElement.Clone(),
                });
        }

        var productos = new List<object>();
        await using (var rows = source.CreateCommand("""
            SELECT a.producto_id, a.producto, a.eje_declarado, a.eje_id, a.objetivo_id, a.resolucion, a.hallazgos::text,
                   a.sugerencias::text, a.pendiente,
                   coalesce((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'tipo', h.tipo, 'ejeId', h.eje_id, 'objetivoId', h.objetivo_id,
                             'resolucion', h.resolucion, 'motivo', h.motivo, 'hallazgos', h.hallazgos, 'fecha', h.registrada_en)
                             ORDER BY h.registrada_en DESC, h.id DESC)
                             FROM sisplan.poa_alineacion h WHERE h.producto_id = a.producto_id), '[]')::text
            FROM sisplan.alineacion_poa(@id) a
            """))
        {
            rows.Parameters.AddWithValue("id", id);
            await using var reader = await rows.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                productos.Add(new
                {
                    productoId = reader.GetGuid(0), producto = reader.GetString(1),
                    ejeDeclarado = reader.IsDBNull(2) ? null : reader.GetString(2),
                    ejeId = reader.IsDBNull(3) ? (Guid?)null : reader.GetGuid(3),
                    objetivoId = reader.IsDBNull(4) ? (Guid?)null : reader.GetGuid(4),
                    resolucion = reader.IsDBNull(5) ? null : reader.GetString(5),
                    hallazgos = JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
                    sugerencias = JsonDocument.Parse(reader.GetString(7)).RootElement.Clone(),
                    pendiente = reader.GetBoolean(8),
                    historial = JsonDocument.Parse(reader.GetString(9)).RootElement.Clone(),
                });
        }
        return Results.Ok(new { peiVersionId = version, ejes, productos });
    }

    // RF-034: el responsable o Planificación relacionan un producto en borrador u observado.
    private static async Task<IResult> LinkAlignmentAsync(Guid id, Guid producto, AlignmentLink? input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (!source.Activa!.Modulos.Pei) return Results.Forbid();
        if (input?.EjeId is not Guid eje) return FieldError("ejeId", "Selecciona un eje de la versión del PEI vinculada.");
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (version, estado, error) = await AlignmentTargetAsync(id, producto, source, tx, ct);
        if (error is not null) return error;
        if (estado is not ("borrador" or "observado"))
            return Conflict("Tras la revisión técnica, Planificación corrige el vínculo con una resolución de compatibilidad.");
        if (await ReferenceErrorAsync(version!.Value, eje, input.ObjetivoId, source, tx, ct) is IResult invalid) return invalid;
        await using var insert = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_alineacion (poa_id, producto_id, pei_version_id, tipo, eje_id, objetivo_id, eje_declarado)
            SELECT @id, @producto, @version, 'vinculo', @eje, @objetivo, eje_declarado FROM sisplan.poa_producto WHERE id=@producto
            RETURNING id
            """, source.Conexion, tx);
        insert.Parameters.AddWithValue("id", id); insert.Parameters.AddWithValue("producto", producto);
        insert.Parameters.AddWithValue("version", version.Value); insert.Parameters.AddWithValue("eje", eje);
        insert.Parameters.AddWithValue("objetivo", (object?)input.ObjetivoId ?? DBNull.Value);
        var created = (Guid)(await insert.ExecuteScalarAsync(ct))!;
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/poas/{id}/alineacion", new { id = created, productoId = producto, ejeId = eje, input.ObjetivoId });
    }

    // RF-036: Planificación resuelve los hallazgos abiertos con constancia, sin versión oficial nueva del POA.
    private static async Task<IResult> ResolveAlignmentAsync(Guid id, Guid producto, AlignmentResolution? input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (!source.Activa!.Modulos.Pei) return Results.Forbid();
        if (input?.Resolucion is not string resolucion || !Resolutions.Contains(resolucion))
            return FieldError("resolucion", "Elige equivalencia confirmada, corregido, incompatible, sin correspondencia o inaplicable.");
        if (string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Trim().Length > 1000)
            return FieldError("motivo", "Deja constancia del criterio en hasta 1000 caracteres.");
        if (resolucion == "corregido" && input.EjeId is null) return FieldError("ejeId", "Indica el eje correcto de la versión del PEI.");
        if (resolucion != "corregido" && (input.EjeId is not null || input.ObjetivoId is not null))
            return FieldError("ejeId", "Solo una corrección cambia el eje u objetivo vinculado.");
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var (version, _, error) = await AlignmentTargetAsync(id, producto, source, tx, ct);
        if (error is not null) return error;
        string hallazgos;
        await using (var state = new NpgsqlCommand(
            "SELECT hallazgos::text FROM sisplan.alineacion_poa(@id) WHERE producto_id=@producto AND pendiente", source.Conexion, tx))
        {
            state.Parameters.AddWithValue("id", id); state.Parameters.AddWithValue("producto", producto);
            if (await state.ExecuteScalarAsync(ct) is not string pending) return Conflict("El producto no tiene hallazgos de alineación pendientes.");
            hallazgos = pending;
        }
        if (resolucion == "corregido" && await ReferenceErrorAsync(version!.Value, input.EjeId!.Value, input.ObjetivoId, source, tx, ct) is IResult invalid)
            return invalid;
        await using var insert = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_alineacion (poa_id, producto_id, pei_version_id, tipo, eje_id, objetivo_id, eje_declarado, resolucion, hallazgos, motivo)
            SELECT @id, @producto, @version, 'resolucion', @eje, @objetivo, eje_declarado, @resolucion, @hallazgos::jsonb, @motivo
            FROM sisplan.poa_producto WHERE id=@producto RETURNING id, registrada_en
            """, source.Conexion, tx);
        insert.Parameters.AddWithValue("id", id); insert.Parameters.AddWithValue("producto", producto);
        insert.Parameters.AddWithValue("version", version!.Value);
        insert.Parameters.AddWithValue("eje", (object?)input.EjeId ?? DBNull.Value);
        insert.Parameters.AddWithValue("objetivo", (object?)input.ObjetivoId ?? DBNull.Value);
        insert.Parameters.AddWithValue("resolucion", resolucion); insert.Parameters.AddWithValue("hallazgos", hallazgos);
        insert.Parameters.AddWithValue("motivo", input.Motivo.Trim());
        Guid created; DateTime fecha;
        await using (var reader = await insert.ExecuteReaderAsync(ct))
        {
            await reader.ReadAsync(ct);
            created = reader.GetGuid(0); fecha = reader.GetDateTime(1);
        }
        try { await tx.CommitAsync(ct); }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.SerializationFailure)
        { return Conflict("Otra persona resolvió la alineación al mismo tiempo. Consulta el resultado."); }
        return Results.Ok(new { id = created, productoId = producto, resolucion, fecha });
    }

    private static async Task<(Guid? Version, string? Estado, IResult? Error)> AlignmentTargetAsync(Guid id, Guid producto,
        SesionInstitucional source, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("""
            SELECT p.pei_version_id, coalesce(f.estado, 'borrador')
            FROM sisplan.poa p JOIN sisplan.poa_producto pr ON pr.poa_id = p.id AND pr.id = @producto
            LEFT JOIN sisplan.poa_producto_flujo f ON f.poa_id = p.id AND f.producto_id = pr.id
            WHERE p.id = @id
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("id", id); command.Parameters.AddWithValue("producto", producto);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return (null, null, Results.NotFound());
        if (reader.IsDBNull(0)) return (null, null, Conflict("Este POA es autónomo: no tiene una versión del PEI con la que alinear sus productos."));
        var estado = reader.GetString(1);
        if (estado == "descartado") return (null, null, Conflict("El producto fue descartado; su alineación queda solo como historia."));
        return (reader.GetGuid(0), estado, null);
    }

    // RF-035: solo referencias activas de la versión del PEI del POA; el objetivo debe pertenecer al eje.
    private static async Task<IResult?> ReferenceErrorAsync(Guid version, Guid eje, Guid? objetivo,
        SesionInstitucional source, NpgsqlTransaction tx, CancellationToken ct, string prefix = "")
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS (SELECT FROM sisplan.eje e
                           CROSS JOIN LATERAL (SELECT v.activo FROM sisplan.eje_version v WHERE v.eje_id = e.id ORDER BY v.revision DESC LIMIT 1) n
                           WHERE e.id = @eje AND e.pei_version_id = @version AND n.activo),
                   @objetivo IS NULL OR EXISTS (SELECT FROM sisplan.objetivo o WHERE o.id = @objetivo AND o.eje_id = @eje AND o.activo)
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("eje", eje); command.Parameters.AddWithValue("version", version);
        command.Parameters.Add(new NpgsqlParameter("objetivo", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)objetivo ?? DBNull.Value });
        await using var reader = await command.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        if (!reader.GetBoolean(0)) return FieldError(prefix + "ejeId", "El eje no existe, está inactivo o no pertenece a la versión del PEI de este POA.");
        if (!reader.GetBoolean(1)) return FieldError(prefix + "objetivoId", "El objetivo no existe, está inactivo o pertenece a otro eje.");
        return null;
    }
}
