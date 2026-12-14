using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-029/RF-030/RF-031/RF-032: modificación ordinaria de la planificación oficial de un producto.
internal static partial class PoaProgramacionEndpoints
{
    private sealed record ModifiedActivity(Guid Id, string? Nombre, string? Meta, string? Unidad, Responsable? Responsable,
        DateOnly? Inicio, DateOnly? Fin, string?[]? Meses, string? Regla);
    private sealed record ModificationInput(Guid ProductoId, DateOnly? Ventana, ModifiedActivity[]? Actividades, string? Justificacion);
    private sealed record ModificationDecision(string? Accion, string? Motivo);
    private sealed record BaseActivity(string Regla, decimal?[] Meses, string Nombre, decimal Meta, string Unidad,
        string Emisor, string Sujeto, DateOnly Inicio, DateOnly Fin);
    private sealed record Proposal(Guid Base, string Json);

    private static readonly JsonSerializerOptions Camel = new(JsonSerializerDefaults.Web);
    private const string Pending = "('presentada','observada','remitida')";

    internal static void MapModificaciones(RouteGroupBuilder plans)
    {
        plans.MapGet("/modificaciones", ListModificationsAsync);
        plans.MapPost("/modificaciones", RequestModificationAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/modificaciones/{modificacion:guid}", UpdateModificationAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/modificaciones/{modificacion:guid}/retiro", WithdrawModificationAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/modificaciones/{modificacion:guid}/decision", DecideModificationAsync).RequireAuthorization("DecidirModificacion");
    }

    private static async Task<IResult> ListModificationsAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            SELECT m.id, m.producto_id, m.version_base, b.numero, m.ventana, m.actividades::text, m.justificacion, m.estado,
                   m.emisor, m.sujeto, m.presentada_en, m.actualizada_en, m.decisiones::text, m.version_producto, n.numero, m.version_poa,
                   b.contenido->>'nombre', m.emisor=current_setting('sisplan.emisor') AND m.sujeto=current_setting('sisplan.sujeto')
            FROM sisplan.poa_modificacion m
            JOIN sisplan.poa_producto_version b ON b.id = m.version_base
            LEFT JOIN sisplan.poa_producto_version n ON n.id = m.version_producto
            WHERE m.poa_id = @id ORDER BY m.presentada_en DESC, m.id
            """);
        command.Parameters.AddWithValue("id", id);
        var items = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            items.Add(new
            {
                id = reader.GetGuid(0), productoId = reader.GetGuid(1), producto = reader.GetString(16),
                versionBase = new { id = reader.GetGuid(2), numero = reader.GetInt32(3) },
                ventana = reader.GetFieldValue<DateOnly>(4),
                actividades = JsonDocument.Parse(reader.GetString(5)).RootElement.Clone(),
                justificacion = reader.GetString(6), estado = reader.GetString(7),
                solicitante = new { emisor = reader.GetString(8), sujeto = reader.GetString(9) }, propia = reader.GetBoolean(17),
                presentadaEn = reader.GetDateTime(10), actualizadaEn = reader.GetDateTime(11),
                decisiones = JsonDocument.Parse(reader.GetString(12)).RootElement.Clone(),
                versionResultante = reader.IsDBNull(13) ? null : new { id = reader.GetGuid(13), numero = reader.GetInt32(14) },
                versionPoa = reader.IsDBNull(15) ? (Guid?)null : reader.GetGuid(15),
            });
        return Results.Ok(items);
    }

    private static async Task<IResult> RequestModificationAsync(Guid id, ModificationInput input, SesionInstitucional source, CancellationToken ct)
    {
        if (Justification(input.Justificacion) is not { } justification)
            return FieldError("justificacion", "Justifica la modificación en hasta 1000 caracteres.");
        if (input.Ventana is not { } window || window != Quarter(window))
            return FieldError("ventana", "Indica el primer día del trimestre de la ventana.");
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, true, ct);
        if (plan is null) return MissingPlan();
        var (proposal, error) = await ValidateModificationAsync(plan, input.ProductoId, window, input.Actividades, true, source.Conexion, tx, ct);
        if (error is not null) return error;
        await using var command = new NpgsqlCommand($"""
            SELECT EXISTS (SELECT FROM sisplan.poa_modificacion WHERE producto_id=@producto AND estado IN {Pending})
                OR EXISTS (SELECT FROM sisplan.poa_descarte WHERE producto_id=@producto AND estado='presentada')
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("producto", input.ProductoId);
        if (await command.ExecuteScalarAsync(ct) is true)
            return Conflict("El producto ya tiene una solicitud de modificación en trámite.");
        command.CommandText = """
            INSERT INTO sisplan.poa_modificacion(id, poa_id, producto_id, version_base, ventana, actividades, justificacion)
            VALUES (@modificacion, @id, @producto, @base, @ventana, @actividades::jsonb, @justificacion)
            """;
        var created = Guid.NewGuid();
        command.Parameters.AddWithValue("modificacion", created);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("base", proposal!.Base);
        command.Parameters.AddWithValue("ventana", window);
        command.Parameters.AddWithValue("actividades", proposal.Json);
        command.Parameters.AddWithValue("justificacion", justification);
        try { await command.ExecuteNonQueryAsync(ct); }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Conflict("El producto ya tiene una solicitud de modificación en trámite.");
        }
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/poas/{id}/modificaciones/{created}", new { id = created, estado = "presentada", versionBase = proposal.Base });
    }

    // RF-032: si cambió la base, el solicitante revisa su propuesta y la vuelve a presentar sobre la versión vigente.
    private static async Task<IResult> UpdateModificationAsync(Guid id, Guid modificacion, ModificationInput input, SesionInstitucional source, CancellationToken ct)
    {
        if (Justification(input.Justificacion) is not { } justification)
            return FieldError("justificacion", "Justifica la modificación en hasta 1000 caracteres.");
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, true, ct);
        if (plan is null) return MissingPlan();
        await using var command = new NpgsqlCommand($"""
            SELECT producto_id, ventana FROM sisplan.poa_modificacion
            WHERE id=@modificacion AND poa_id=@id AND estado IN {Pending}
              AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto') FOR UPDATE
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("modificacion", modificacion);
        command.Parameters.AddWithValue("id", id);
        Guid product; DateOnly window;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Conflict("Solo quien la presentó puede actualizar una solicitud en trámite.");
            product = reader.GetGuid(0); window = reader.GetFieldValue<DateOnly>(1);
        }
        var (proposal, error) = await ValidateModificationAsync(plan, product, window, input.Actividades, false, source.Conexion, tx, ct);
        if (error is not null) return error;
        command.CommandText = """
            UPDATE sisplan.poa_modificacion SET estado='presentada', version_base=@base, actividades=@actividades::jsonb,
                justificacion=@justificacion, actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado','presentada','motivo','Propuesta actualizada','fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),'versionBase',@base)
            WHERE id=@modificacion
            """;
        command.Parameters.AddWithValue("base", proposal!.Base);
        command.Parameters.AddWithValue("actividades", proposal.Json);
        command.Parameters.AddWithValue("justificacion", justification);
        await command.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { id = modificacion, estado = "presentada", versionBase = proposal.Base });
    }

    private static async Task<IResult> WithdrawModificationAsync(Guid id, Guid modificacion, SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand($"""
            UPDATE sisplan.poa_modificacion SET estado='retirada', actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado','retirada','fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
            WHERE id=@modificacion AND poa_id=@id AND estado IN {Pending}
              AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
            """);
        command.Parameters.AddWithValue("modificacion", modificacion);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteNonQueryAsync(ct) == 1
            ? Results.Ok(new { id = modificacion, estado = "retirada" })
            : Conflict("Solo quien la presentó puede retirar una solicitud que aún no se resolvió.");
    }

    private static async Task<IResult> DecideModificationAsync(Guid id, Guid modificacion, ModificationDecision input, SesionInstitucional source, CancellationToken ct)
    {
        var role = source.Activa!.Rol;
        var motivo = input.Motivo?.Trim();
        if (motivo is { Length: > 1000 } || motivo?.Contains('\0') == true)
            return FieldError("motivo", "El motivo admite hasta 1000 caracteres.");
        if (input.Accion is "observar" or "rechazar" && string.IsNullOrEmpty(motivo))
            return FieldError("motivo", "Indica el motivo de la observación o del rechazo.");
        // Revisión de Área sobre la presentada; aprobación y aplicación de Planificación sobre la remitida.
        var (desde, hacia) = (input.Accion, role) switch
        {
            ("remitir", "DirectorArea") => ("presentada", "remitida"),
            ("observar" or "rechazar", "DirectorArea") => ("presentada", input.Accion == "observar" ? "observada" : "rechazada"),
            ("observar" or "rechazar", "DirectorPlanificacion") => ("remitida", input.Accion == "observar" ? "observada" : "rechazada"),
            ("aplicar", "DirectorPlanificacion") => ("remitida", "aplicada"),
            ("remitir" or "observar" or "rechazar" or "aplicar", _) => (null, null),
            _ => ("", ""),
        };
        if (desde == "") return FieldError("accion", "Elige remitir, observar, rechazar o aplicar.");
        if (desde is null) return Results.Problem(statusCode: 403, title: "El rol activo no decide esta etapa de la modificación.");
        if (hacia == "aplicada") return await ApplyModificationAsync(id, modificacion, motivo, source, ct);
        await using var command = source.CreateCommand("""
            UPDATE sisplan.poa_modificacion SET estado=@hacia, actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado',@hacia,'motivo',@motivo,'fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
            WHERE id=@modificacion AND poa_id=@id AND estado=@desde
            """);
        command.Parameters.AddWithValue("hacia", hacia!);
        command.Parameters.AddWithValue("desde", desde);
        command.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)motivo ?? DBNull.Value);
        command.Parameters.AddWithValue("modificacion", modificacion);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteNonQueryAsync(ct) == 1
            ? Results.Ok(new { id = modificacion, estado = hacia })
            : Conflict("La solicitud no está en la etapa que corresponde a esta decisión.");
    }

    // RF-030/RF-031: solo tras la aprobación y si la versión vigente es la misma que la base de la solicitud.
    private static async Task<IResult> ApplyModificationAsync(Guid id, Guid modificacion, string? motivo, SesionInstitucional source, CancellationToken ct)
    {
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, true, ct);
        if (plan is null) return MissingPlan();
        await using var command = new NpgsqlCommand("""
            SELECT producto_id, ventana, version_base, actividades::text FROM sisplan.poa_modificacion
            WHERE id=@modificacion AND poa_id=@id AND estado='remitida' FOR UPDATE
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("modificacion", modificacion);
        command.Parameters.AddWithValue("id", id);
        Guid product, requestedBase; DateOnly window; string stored;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Conflict("La solicitud no está remitida a Planificación o ya se resolvió.");
            product = reader.GetGuid(0); window = reader.GetFieldValue<DateOnly>(1); requestedBase = reader.GetGuid(2); stored = reader.GetString(3);
        }
        var activities = JsonSerializer.Deserialize<ModifiedActivity[]>(stored, Camel)!;
        var (proposal, error) = await ValidateModificationAsync(plan, product, window, activities, false, source.Conexion, tx, ct);
        if (error is not null) return error;
        if (proposal!.Base != requestedBase)
            return Conflict("La versión del producto cambió después de presentar la solicitud. Quien la presentó debe revisarla y actualizarla.");

        command.CommandText = """
            INSERT INTO sisplan.poa_actividad(id, poa_id, producto_id, nombre, meta, unidad, responsable_emisor, responsable_sujeto,
                fecha_inicio, fecha_fin, meses, regla)
            SELECT p.id, @id, @producto, p.nombre, p.meta::numeric, p.unidad, p.responsable->>'emisor', p.responsable->>'sujeto',
                p.inicio, p.fin, p.meses, p.regla
            FROM jsonb_to_recordset(@actividades::jsonb) p(id uuid, nombre text, meta text, unidad text, responsable jsonb,
                inicio date, fin date, meses jsonb, regla text)
            WHERE NOT EXISTS (SELECT FROM sisplan.poa_actividad a WHERE a.id = p.id);

            -- La copia de trabajo refleja la planificación vigente: la ejecución valida contra ella al responsable.
            UPDATE sisplan.poa_actividad a SET nombre=p.nombre, meta=p.meta::numeric, unidad=p.unidad,
                responsable_emisor=p.responsable->>'emisor', responsable_sujeto=p.responsable->>'sujeto',
                fecha_inicio=p.inicio, fecha_fin=p.fin, meses=p.meses
            FROM jsonb_to_recordset(@actividades::jsonb) p(id uuid, nombre text, meta text, unidad text, responsable jsonb,
                inicio date, fin date, meses jsonb, regla text)
            WHERE a.id = p.id AND a.poa_id = @id AND a.producto_id = @producto;

            WITH base AS (
                SELECT v.contenido, v.numero, c.id AS composicion, c.dependencia_id, o.id AS oficial
                FROM (SELECT * FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1) o
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id = ANY(o.composiciones) AND cp.version_id=@base
                JOIN sisplan.poa_composicion_area c ON c.id = cp.composicion_id
                JOIN sisplan.poa_producto_version v ON v.id = cp.version_id
            ), producto AS (
                INSERT INTO sisplan.poa_producto_version(id, poa_id, producto_id, numero, contenido)
                SELECT @nueva, @id, @producto, b.numero + 1, jsonb_build_object('nombre', b.contenido->>'nombre', 'actividades',
                    (SELECT jsonb_agg(to_jsonb(a) || jsonb_build_object('nombre', p.nombre, 'meta', p.meta::numeric, 'unidad', p.unidad,
                        'responsable_emisor', p.responsable->>'emisor', 'responsable_sujeto', p.responsable->>'sujeto',
                        'fecha_inicio', p.inicio, 'fecha_fin', p.fin, 'meses', p.meses, 'regla', p.regla) ORDER BY a.id)
                     FROM jsonb_to_recordset(@actividades::jsonb) p(id uuid, nombre text, meta text, unidad text, responsable jsonb,
                        inicio date, fin date, meses jsonb, regla text)
                     JOIN sisplan.poa_actividad a ON a.id = p.id))
                FROM base b RETURNING id
            ), composicion AS (
                INSERT INTO sisplan.poa_composicion_area(id, poa_id, dependencia_id, estado, decision)
                SELECT @composicion, @id, b.dependencia_id, 'publicada', @decision FROM base b RETURNING id
            )
            SELECT b.composicion FROM base b CROSS JOIN producto CROSS JOIN composicion;
            """;
        var created = Guid.NewGuid();
        var composition = Guid.NewGuid();
        command.Parameters.AddWithValue("producto", product);
        command.Parameters.AddWithValue("base", requestedBase);
        command.Parameters.AddWithValue("actividades", proposal.Json);
        command.Parameters.AddWithValue("nueva", created);
        command.Parameters.AddWithValue("composicion", composition);
        command.Parameters.AddWithValue("decision", motivo ?? "Modificación ordinaria aplicada");
        if (await command.ExecuteScalarAsync(ct) is not Guid previous)
            return Conflict("La versión del producto cambió después de presentar la solicitud. Quien la presentó debe revisarla y actualizarla.");
        command.Parameters.AddWithValue("anterior", previous);
        // RF-031: la nueva composición refiere la versión nueva de este producto y conserva la de los demás.
        command.CommandText = """
            INSERT INTO sisplan.poa_composicion_producto(institucion_id, composicion_id, producto_id, version_id)
            SELECT cp.institucion_id, @composicion, cp.producto_id, CASE WHEN cp.version_id=@base THEN @nueva ELSE cp.version_id END
            FROM sisplan.poa_composicion_producto cp WHERE cp.composicion_id=@anterior;

            SELECT sisplan.trasladar_participaciones(@base, @nueva);

            WITH oficial AS (
                INSERT INTO sisplan.poa_version_oficial(id, poa_id, numero, composiciones)
                SELECT gen_random_uuid(), poa_id, numero + 1, array_replace(composiciones, @anterior, @composicion)
                FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1 RETURNING id)
            UPDATE sisplan.poa_modificacion SET estado='aplicada', version_producto=@nueva, version_poa=o.id, actualizada_en=clock_timestamp(),
                decisiones=decisiones || jsonb_build_object('estado','aplicada','motivo',@motivo,'fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),
                    'versionProducto',@nueva,'versionPoa',o.id)
            FROM oficial o WHERE poa_modificacion.id=@modificacion
            RETURNING o.id;
            """;
        command.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)motivo ?? DBNull.Value);
        Guid official;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            // El INSERT no devuelve filas: el primer resultado es el traslado y el segundo la versión oficial.
            await reader.NextResultAsync(ct);
            if (!await reader.ReadAsync(ct)) return Conflict("No se pudo registrar la versión oficial nueva.");
            official = reader.GetGuid(0);
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new { id = modificacion, estado = "aplicada", versionProducto = created, versionPoa = official });
    }

    // Valida la propuesta contra la versión oficial vigente del producto y su ejecución (decisión del equipo:
    // solo actividades y solo meses desde la ventana, sin tocar ejecución reconocida ni trimestres cerrados).
    private static async Task<(Proposal?, IResult?)> ValidateModificationAsync(Plan plan, Guid product, DateOnly window,
        ModifiedActivity[]? activities, bool checkWindow, NpgsqlConnection connection, NpgsqlTransaction tx, CancellationToken ct)
    {
        if (activities is not { Length: > 0 and <= 200 } || activities.Select(a => a.Id).Distinct().Count() != activities.Length
            || activities.Any(a => a.Id == Guid.Empty))
            return (null, FieldError("actividades", "Incluye entre 1 y 200 actividades con identificadores distintos."));
        if (plan.Estado is not ("publicado" or "en_ejecucion"))
            return (null, Conflict("Solo se modifica la planificación de un POA publicado."));
        if (window.Year != plan.Anio)
            return (null, FieldError("ventana", "La ventana debe pertenecer al año del POA."));

        await using var command = new NpgsqlCommand("""
            SELECT v.id, v.contenido::text
            FROM (SELECT composiciones FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1) o
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(o.composiciones) AND cp.producto_id=@producto
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id;
            SELECT sisplan.ventana_abierta(@ventana, true),
                   EXISTS (SELECT FROM sisplan.poa_cierre WHERE poa_id=@id AND periodo=@ventana);
            SELECT actividad_id, periodo, reconocido + reservado FROM sisplan.poa_saldo_mes WHERE poa_id=@id AND producto_id=@producto;
            SELECT DISTINCT actividad_id FROM sisplan.poa_ejecucion WHERE poa_id=@id;
            SELECT codigo FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual();
            SELECT emisor, sujeto FROM sisplan.responsables_poa(@area);
            SELECT id FROM sisplan.poa_actividad WHERE id = ANY(@ids) AND NOT (poa_id=@id AND producto_id=@producto);
            """, connection, tx);
        command.Parameters.AddWithValue("id", plan.Id);
        command.Parameters.AddWithValue("producto", product);
        command.Parameters.AddWithValue("ventana", window);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)plan.DependenciaId ?? DBNull.Value);
        command.Parameters.AddWithValue("ids", activities.Select(a => a.Id).ToArray());
        Guid baseVersion; Dictionary<Guid, BaseActivity> current = []; bool open, closed;
        var executed = new Dictionary<(Guid, int), decimal>();
        var withExecution = new HashSet<Guid>();
        var units = new HashSet<string>(StringComparer.Ordinal);
        var responsibles = new HashSet<(string, string)>();
        var foreign = new HashSet<Guid>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct))
                return (null, Results.Problem(statusCode: 404, title: "El producto no tiene una versión oficial en este POA."));
            baseVersion = reader.GetGuid(0);
            using (var content = JsonDocument.Parse(reader.GetString(1)))
                foreach (var item in content.RootElement.GetProperty("actividades").EnumerateArray())
                    current[item.GetProperty("id").GetGuid()] = new(
                        item.TryGetProperty("regla", out var regla) && regla.GetString() is { } r ? r : "acumulativa",
                        item.GetProperty("meses").EnumerateArray().Select(Month).ToArray(),
                        item.GetProperty("nombre").GetString()!, Month(item.GetProperty("meta"))!.Value,
                        item.GetProperty("unidad").GetString()!, item.GetProperty("responsable_emisor").GetString()!,
                        item.GetProperty("responsable_sujeto").GetString()!,
                        DateOnly.Parse(item.GetProperty("fecha_inicio").GetString()!, CultureInfo.InvariantCulture),
                        DateOnly.Parse(item.GetProperty("fecha_fin").GetString()!, CultureInfo.InvariantCulture));
            await reader.NextResultAsync(ct); await reader.ReadAsync(ct);
            open = reader.GetBoolean(0); closed = reader.GetBoolean(1);
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct)) executed[(reader.GetGuid(0), reader.GetFieldValue<DateOnly>(1).Month)] = reader.GetDecimal(2);
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct)) withExecution.Add(reader.GetGuid(0));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct)) units.Add(reader.GetString(0));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct)) responsibles.Add((reader.GetString(0), reader.GetString(1)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct)) foreign.Add(reader.GetGuid(0));
        }
        if (checkWindow && !open)
            return (null, Conflict("La ventana de solicitudes de ese trimestre no está abierta."));
        if (closed)
            return (null, Conflict("El trimestre de la ventana ya está cerrado."));
        if (foreign.Count > 0)
            return (null, Conflict("Un identificador de actividad ya pertenece a otro producto."));

        var normalized = new List<object>();
        var changed = activities.Length != current.Count;
        foreach (var activity in activities)
        {
            if (Name(activity.Nombre) is not { } name)
                return (null, FieldError("nombre", "Indica cada actividad con hasta 250 caracteres."));
            if (activity.Meta?.Length is not (> 0 and <= 17) || !Quantity().IsMatch(activity.Meta))
                return (null, FieldError("meta", $"Indica una meta válida para «{name}»."));
            if (activity.Unidad is not { } unit || !units.Contains(unit))
                return (null, FieldError("unidad", $"Elige una unidad de esta institución para «{name}»."));
            if (activity.Responsable is not { } responsible || !responsibles.Contains((responsible.Emisor, responsible.Sujeto)))
                return (null, FieldError("responsable", $"Elige un responsable activo de la dependencia para «{name}»."));
            if (activity.Inicio is not { } start || activity.Fin is not { } end || end < start || start < plan.Inicio || end > plan.Fin)
                return (null, FieldError("fin", $"Indica fechas ordenadas dentro de la vigencia del POA para «{name}»."));
            if (activity.Meses is not { Length: 12 } months || months.Any(v => v is not null && (v.Length is not (> 0 and <= 17) || !Quantity().IsMatch(v))))
                return (null, FieldError("meses", $"Indica doce valores mensuales para «{name}»."));
            var values = months.Select(v => v is null ? (decimal?)null : decimal.Parse(v, CultureInfo.InvariantCulture)).ToArray();
            var rule = activity.Regla ?? "acumulativa";
            var existing = current.GetValueOrDefault(activity.Id);
            if (existing is not null && rule != existing.Regla)
                return (null, FieldError("regla", $"La regla de acumulación de «{name}» no cambia en una modificación."));
            if (rule is not ("acumulativa" or "valor_final"))
                return (null, FieldError("regla", "Elige la regla acumulativa o de valor final."));
            var programmed = values.OfType<decimal>().ToArray();
            var meta = decimal.Parse(activity.Meta, CultureInfo.InvariantCulture);
            if (programmed.Length == 0 || (rule == "valor_final" ? values.Last(v => v is not null)!.Value : programmed.Sum()) != meta)
                return (null, FieldError("meses", $"La meta de «{name}» debe coincidir con la suma de aportes o el último valor, según su regla."));
            for (var month = 1; month <= 12; month++)
            {
                var before = existing?.Meses.ElementAtOrDefault(month - 1);
                var after = values[month - 1];
                if (month < window.Month && before != after)
                    return (null, FieldError("meses", $"Los meses anteriores a la ventana de «{name}» no cambian."));
                if (after != before) changed = true;
                if ((after ?? 0) < executed.GetValueOrDefault((activity.Id, month)))
                    return (null, FieldError("meses", $"El mes {month} de «{name}» no puede quedar por debajo de lo ya ejecutado."));
            }
            changed |= existing is not null && (existing.Nombre != name || existing.Meta != meta || existing.Unidad != unit
                || existing.Emisor != responsible.Emisor || existing.Sujeto != responsible.Sujeto || existing.Inicio != start || existing.Fin != end);
            normalized.Add(new
            {
                id = activity.Id, nombre = name, meta = activity.Meta, unidad = unit,
                responsable = new { emisor = responsible.Emisor, sujeto = responsible.Sujeto },
                inicio = start, fin = end, meses = months, regla = rule, nueva = existing is null,
            });
            changed |= existing is null;
        }
        var excluded = current.Keys.Except(activities.Select(a => a.Id)).ToArray();
        if (excluded.Any(withExecution.Contains))
            return (null, FieldError("actividades", "No se puede excluir una actividad que ya tiene ejecución registrada."));
        if (!changed)
            return (null, FieldError("actividades", "La propuesta no cambia la planificación vigente."));
        return (new Proposal(baseVersion, JsonSerializer.Serialize(normalized, Camel)), null);
    }

    private static decimal? Month(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.Null => null,
        JsonValueKind.Number => value.GetDecimal(),
        JsonValueKind.String => decimal.Parse(value.GetString()!, CultureInfo.InvariantCulture),
        _ => null,
    };

    private static DateOnly Quarter(DateOnly date) => new(date.Year, (date.Month - 1) / 3 * 3 + 1, 1);

    private static string? Justification(string? value) =>
        value?.Trim() is { Length: > 0 and <= 1000 } text && !text.Contains('\0') ? text : null;
}
