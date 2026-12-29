using System.Globalization;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record Plan(Guid Id, int Anio, string Estado, DateOnly Inicio, DateOnly Fin,
        Guid? DependenciaId, string? PresupuestoReferencia, long Revision, bool MultiArea)
    {
        public string ETag => $"\"{Id:N}-r{Revision.ToString(CultureInfo.InvariantCulture)}\"";
    }

    private sealed record Responsable(string Emisor, string Sujeto);
    private sealed record Producto(Guid Id, string Nombre, string Estado = "borrador", Guid? VersionId = null,
        string? Descripcion = null, Responsable? ResponsablePrincipal = null, Guid? DependenciaId = null, bool PuedeRetirar = false);
    private sealed record Actividad(Guid Id, Guid ProductoId, string Nombre, string Meta, string Unidad,
        Responsable Responsable, DateOnly Inicio, DateOnly Fin, string?[] Meses, string? Regla, bool Excluida = false,
        string? IndicadorOperativo = null, string? MedioVerificacion = null, string? Tareas = null);
    private sealed record Evento(string Accion, string EstadoAnterior, string EstadoNuevo, long Revision,
        string? Motivo, string Sujeto, DateTime Fecha, Guid? ComposicionId);
    private sealed record AreaInput(Guid DependenciaId);
    private sealed record ProductInput(string? Nombre, string? Descripcion, Responsable? ResponsablePrincipal, Guid? DependenciaId);
    private sealed record ActivityInput(Guid ProductoId, string? Nombre, string? Meta, string? Unidad,
        Responsable? Responsable, DateOnly? Inicio, DateOnly? Fin, string?[]? Meses, string? Regla = "acumulativa",
        string? IndicadorOperativo = null, string? MedioVerificacion = null, string? Tareas = null);
    private sealed record TransitionInput(string? Accion, string? Motivo, Guid[]? Versiones = null, Guid? DependenciaId = null, Guid? ComposicionId = null);
    private sealed record Transition(string Estado, string Rol, string Destino, bool Motivo = false);

    private static readonly Dictionary<string, Transition[]> Transitions = new(StringComparer.Ordinal)
    {
        ["aprobar_area"] = [new("en_revision", "DirectorArea", "en_revision")],
        ["consolidar"] = [new("aprobado_area", "DirectorPlanificacion", "consolidado")],
        ["aprobar"] = [new("consolidado", "MaximaAutoridad", "aprobado")],
        ["publicar"] = [new("aprobado", "DirectorPlanificacion", "publicado")],
        ["devolver"] = [
            new("en_revision", "DirectorArea", "en_revision", true),
            new("consolidado", "MaximaAutoridad", "observado", true),
        ],
        ["rechazar"] = [
            new("en_revision", "DirectorArea", "en_revision", true),
            new("consolidado", "MaximaAutoridad", "rechazado", true),
        ],
    };

    public static void MapPoaProgramacion(this RouteGroupBuilder api)
    {
        var plans = api.MapGroup("/poas/{id:guid}");
        plans.MapGet("/programacion", ReadAsync);
        plans.MapDelete("/productos/{producto:guid}", (Guid id, Guid producto, HttpRequest request, HttpResponse response, SesionInstitucional source, CancellationToken ct) =>
            DeleteItemAsync(id, true, producto, request, response, source, ct)).RequireAuthorization("FormularPoa");
        plans.MapDelete("/actividades/{activityId:guid}", (Guid id, Guid activityId, HttpRequest request, HttpResponse response, SesionInstitucional source, CancellationToken ct) =>
            DeleteItemAsync(id, false, activityId, request, response, source, ct)).RequireAuthorization("FormularPoa");
        plans.MapDelete("", DeleteDraftAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/excel", PrepararExcel).WithMetadata(LimiteCarga.Excel).RequireAuthorization("FormularPoa");
        plans.MapPost("/excel/{importacion:guid}/confirmar", ConfirmarExcel).WithMetadata(LimiteCarga.Excel).RequireAuthorization("FormularPoa");
        plans.MapGet("/excel", RevisionesExcel).RequireAuthorization("FormularPoa");
        plans.MapPut("/dependencia", AssignAreaAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/areas/{area:guid}", AddAreaAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/pei", VincularPei).RequireAuthorization("FormularPoa");
        plans.MapPost("/productos", CreateProductAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/productos/{producto:guid}", UpdateProductAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/actividades/{activityId:guid}", SaveActivityAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/productos/{producto:guid}/transiciones", ProductTransitionAsync).RequireAuthorization("TransitarPoa");
        plans.MapPost("/participaciones", ProposeParticipationAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/participaciones/{participacion:guid}/retiro", WithdrawParticipationAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/participaciones/cambios", RequestChangeAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/participaciones/cambios/{cambio:guid}/retiro", WithdrawChangeAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/participaciones/cambios/{cambio:guid}/decision", DecideChangeAsync).RequireAuthorization("DecidirParticipacion");
        api.MapGet("/conformidades-participacion", PendingConformitiesAsync).RequireAuthorization("DecidirParticipacion");
        api.MapPost("/conformidades-participacion/{objeto}/{expediente:guid}", DecideConformityAsync).RequireAuthorization("DecidirParticipacion");
        plans.MapPost("/transiciones", TransitionAsync).RequireAuthorization("TransitarPoa");
        MapModificaciones(plans);
        MapDescartes(plans);
        MapAlineacion(plans);
        MapHistorialProducto(plans);
    }

    private static async Task<IResult> DeleteItemAsync(Guid id, bool producto, Guid elemento, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, tx, ct);
        if (error is not null) return error;
        if (!Editable(plan!.Estado)) return Conflict("El POA no está en formulación.");
        await using var cmd = new NpgsqlCommand(producto ? """
            SELECT EXISTS(SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=p.id)
            FROM sisplan.poa_producto p WHERE p.poa_id=@id AND p.id=@elemento
            """ : """
            SELECT EXISTS(SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=p.id)
            FROM sisplan.poa_actividad a JOIN sisplan.poa_producto p ON p.id=a.producto_id
            WHERE a.poa_id=@id AND a.id=@elemento
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("elemento", elemento);
        if (await cmd.ExecuteScalarAsync(ct) is not bool tramitado) return Results.NotFound();
        if (tramitado) return Conflict("Solo se pueden eliminar elementos en borrador sin tramitar.");
        cmd.CommandText = producto ? "DELETE FROM sisplan.poa_producto WHERE poa_id=@id AND id=@elemento"
                                   : "DELETE FROM sisplan.poa_actividad WHERE poa_id=@id AND id=@elemento";
        try
        {
            if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Results.NotFound();
        }
        catch (PostgresException ex) when (ex.SqlState is PostgresErrorCodes.ForeignKeyViolation or PostgresErrorCodes.RestrictViolation)
        {
            return Conflict("El elemento tiene dependencias. No se eliminó ningún registro.");
        }
        var updated = await AdvanceAsync(plan, plan.Estado, tx, ct);
        await tx.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.NoContent();
    }

    private static async Task<IResult> DeleteDraftAsync(Guid id, HttpRequest request, SesionInstitucional source, CancellationToken ct)
    {
        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null) return error;
        if (plan!.MultiArea) return Conflict("El expediente anual está compartido con otras áreas.");
        if (plan.Estado is not ("borrador" or "formulacion"))
            return Conflict("Solo se puede eliminar un POA en borrador.");

        await using var command = new NpgsqlCommand("DELETE FROM sisplan.poa WHERE id=@id", source.Conexion, transaction);
        command.Parameters.AddWithValue("id", id);
        try
        {
            if (await command.ExecuteNonQueryAsync(ct) == 0)
                return MissingPlan();
            await transaction.CommitAsync(ct);
            return Results.NoContent();
        }
        catch (PostgresException ex) when (ex.SqlState is PostgresErrorCodes.ForeignKeyViolation or PostgresErrorCodes.RestrictViolation)
        {
            return Conflict("El borrador tiene productos, historial u otros registros asociados.");
        }
    }

    private static async Task<IResult> ReadAsync(Guid id, HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        await using var transaction = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var plan = await ReadPlanAsync(source.Conexion, transaction, id, false, ct);
        if (plan is null)
            return MissingPlan();

        var sql = $"""
            SELECT p.id, p.nombre, coalesce(f.estado,'borrador'), (SELECT v.id FROM sisplan.poa_producto_version v WHERE v.producto_id=p.id ORDER BY v.numero DESC LIMIT 1), p.descripcion, p.responsable_principal_emisor, p.responsable_principal_sujeto, p.dependencia_id, ({PuedeRetirarProductoSql}) FROM sisplan.poa_producto p LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id=p.id AND f.poa_id=p.poa_id WHERE p.poa_id=@id ORDER BY p.nombre, p.id;
            -- RF-031: con versión oficial, la actividad se muestra como rige en ella; si la versión la excluyó, se marca.
            SELECT a.id, a.producto_id, coalesce(o.item->>'nombre', a.nombre), coalesce((o.item->>'meta')::numeric, a.meta),
                   coalesce(o.item->>'unidad', a.unidad), coalesce(o.item->>'responsable_emisor', a.responsable_emisor),
                   coalesce(o.item->>'responsable_sujeto', a.responsable_sujeto), coalesce((o.item->>'fecha_inicio')::date, a.fecha_inicio),
                   coalesce((o.item->>'fecha_fin')::date, a.fecha_fin), coalesce(o.item->'meses', a.meses), coalesce(o.item->>'regla', a.regla),
                   o.version IS NOT NULL AND o.item IS NULL,
                   coalesce(o.item->>'indicador_operativo', a.indicador_operativo),
                   coalesce(o.item->>'medio_verificacion', a.medio_verificacion), coalesce(o.item->>'tareas', a.tareas)
                FROM sisplan.poa_actividad a
                LEFT JOIN LATERAL (
                    SELECT v.id AS version, (SELECT x FROM jsonb_array_elements(v.contenido->'actividades') x WHERE x->>'id'=a.id::text) AS item
                    FROM (SELECT composiciones FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1) ov
                    JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(ov.composiciones) AND cp.producto_id=a.producto_id
                    JOIN sisplan.poa_producto_version v ON v.id=cp.version_id) o ON true
                WHERE a.poa_id=@id ORDER BY 8, 3, a.id;
            SELECT accion, estado_anterior, estado_nuevo, revision, motivo, sujeto, registrada_en, composicion_id
                FROM sisplan.poa_transicion WHERE poa_id=@id ORDER BY revision DESC;
            SELECT emisor, sujeto FROM sisplan.responsables_poa(@area);
            SELECT c.id,c.estado,c.decision,v.id,v.numero,v.contenido->>'nombre',o.numero,
                   d.nombre,c.dependencia_id,sisplan.puede_retirar_composicion(c.id)
            FROM sisplan.poa_composicion_area c
            JOIN sisplan.dependencia d ON d.id=c.dependencia_id AND d.institucion_id=c.institucion_id
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=c.id
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id
            LEFT JOIN sisplan.poa_version_oficial o ON o.poa_id=c.poa_id AND c.id=ANY(o.composiciones)
            WHERE c.poa_id=@id ORDER BY c.creada_en DESC,v.contenido->>'nombre',v.id;
            """ + ParticipationsSql + $"""
            SELECT d.id,d.nombre,r.emisor,r.sujeto
            FROM ({AreasDelExpediente}) a JOIN sisplan.dependencia d ON d.id=a.dependencia_id
            LEFT JOIN LATERAL sisplan.responsables_poa(d.id) r ON true
            WHERE d.activa AND (sisplan.dependencia_actual() IS NULL OR d.id=sisplan.dependencia_actual())
            ORDER BY d.nombre,d.id,r.emisor,r.sujeto;
            """;
        await using var command = new NpgsqlCommand(sql, source.Conexion, transaction);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)plan.DependenciaId ?? DBNull.Value);
        var productos = new List<Producto>();
        var actividades = new List<Actividad>();
        var composiciones = new List<object>();
        var historial = new List<Evento>();
        var responsables = new List<Responsable>();
        var participaciones = new List<Participation>();
        var involucrados = new List<object>();
        var unidades = new List<Unit>();
        var cambiosParticipacion = new List<object>();
        var participantesVigentes = new List<object>();
        var areas = new Dictionary<Guid, AreaFormulacion>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
                productos.Add(new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetGuid(3), reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.IsDBNull(5) ? null : new Responsable(reader.GetString(5), reader.GetString(6)),
                    reader.IsDBNull(7) ? null : reader.GetGuid(7), Editable(plan.Estado) && reader.GetBoolean(8)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                actividades.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2),
                    reader.GetDecimal(3).ToString(CultureInfo.InvariantCulture), reader.GetString(4),
                    new(reader.GetString(5), reader.GetString(6)),
                    reader.GetFieldValue<DateOnly>(7), reader.GetFieldValue<DateOnly>(8),
                    System.Text.Json.JsonSerializer.Deserialize<string?[]>(reader.GetString(9)) ?? new string?[12], reader.IsDBNull(10) ? null : reader.GetString(10),
                    reader.GetBoolean(11), reader.IsDBNull(12) ? null : reader.GetString(12),
                    reader.IsDBNull(13) ? null : reader.GetString(13), reader.IsDBNull(14) ? null : reader.GetString(14)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                historial.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt64(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5), reader.GetDateTime(6),
                    reader.IsDBNull(7) ? null : reader.GetGuid(7)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                responsables.Add(new(reader.GetString(0), reader.GetString(1)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                composiciones.Add(new { composicionId=reader.GetGuid(0), estado=reader.GetString(1), motivo=reader.IsDBNull(2)?null:reader.GetString(2), versionId=reader.GetGuid(3), numero=reader.GetInt32(4), producto=reader.GetString(5), poaVersion=reader.IsDBNull(6)?(int?)null:reader.GetInt32(6),
                    area=reader.GetString(7), dependenciaId=reader.GetGuid(8), puedeRetirar=reader.GetBoolean(9) });
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                participaciones.Add(ReadParticipation(reader));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                involucrados.Add(reader.IsDBNull(3)
                    ? new Responsable(reader.GetString(0), reader.GetString(1))
                    : new { emisor = reader.GetString(0), sujeto = reader.GetString(1),
                        nombre = reader.GetString(2), dependenciaId = reader.GetGuid(3) });
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                unidades.Add(new(reader.GetGuid(0), reader.GetString(1)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                cambiosParticipacion.Add(ReadChange(reader));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                participantesVigentes.Add(ReadCurrentParticipant(reader));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var area = reader.GetGuid(0);
                if (!areas.TryGetValue(area, out var detalleArea))
                    areas.Add(area, detalleArea = new(area, reader.GetString(1), []));
                if (!reader.IsDBNull(2)) detalleArea.Responsables.Add(new(reader.GetString(2), reader.GetString(3)));
            }
        }
        await transaction.CommitAsync(ct);
        response.Headers.ETag = plan.ETag;
        return Results.Ok(new { plan, productos, actividades, historial, responsables, composiciones, participaciones, involucrados,
            unidades, cambiosParticipacion, participantesVigentes, areasFormulacion = areas.Values });
    }

    private static async Task<IResult> AssignAreaAsync(Guid id, AreaInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.LimitadaAlArea)
            return Results.Problem(statusCode: 403, title: "La asignación de una dependencia requiere alcance institucional.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("La dependencia se asigna durante la formulación o corrección.");
        if (plan.MultiArea)
            return Conflict("El área inicial queda fijada cuando otras áreas participan en el POA.");

        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.dependencia WHERE id=@area AND activa),
                   EXISTS(SELECT FROM sisplan.poa_actividad WHERE poa_id=@id)
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("area", input.DependenciaId);
        command.Parameters.AddWithValue("id", id);
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            await reader.ReadAsync(ct);
            if (!reader.GetBoolean(0))
                return FieldError("dependenciaId", "Elige una dependencia activa de esta institución.");
            if (reader.GetBoolean(1))
                return Conflict("La dependencia queda fijada al programar la primera actividad.");
        }

        var updated = plan;
        if (plan.DependenciaId != input.DependenciaId)
        {
            command.CommandText = """
                UPDATE sisplan.poa SET dependencia_id=@area, revision=revision+1 WHERE id=@id;
                UPDATE sisplan.poa_producto SET dependencia_id=@area WHERE poa_id=@id AND dependencia_id IS DISTINCT FROM @area;
                """;
            await command.ExecuteNonQueryAsync(ct);
            updated = plan with { DependenciaId = input.DependenciaId, Revision = plan.Revision + 1 };
        }
        await transaction.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.Ok(updated);
    }

    private static Task<IResult> CreateProductAsync(Guid id, ProductInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct) =>
        SaveProductAsync(id, null, input, request, response, source, ct);

    private static Task<IResult> UpdateProductAsync(Guid id, Guid producto, ProductInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct) =>
        SaveProductAsync(id, producto, input, request, response, source, ct);

    private static async Task<IResult> SaveProductAsync(Guid id, Guid? producto, ProductInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (Name(input.Nombre) is not { } name)
            return FieldError("nombre", "Indica un nombre de producto de hasta 250 caracteres.");
        var descripcion = input.Descripcion?.Trim();
        if (descripcion is { Length: > 2000 } || descripcion?.Contains('\0') == true)
            return FieldError("descripcion", "Usa hasta 2.000 caracteres.");
        var principal = input.ResponsablePrincipal;
        if (principal is not null && (principal.Emisor?.Length is not (> 0 and <= 2048)
            || principal.Sujeto?.Length is not (> 0 and <= 255) || principal.Emisor.Contains('\0') || principal.Sujeto.Contains('\0')))
            return FieldError("responsablePrincipal", "Selecciona un responsable de la dependencia.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("La programación solo se puede editar en formulación o al recibir observaciones.");

        var productId = producto ?? Guid.NewGuid();
        await using var command = new NpgsqlCommand { Connection = source.Conexion, Transaction = transaction };
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("producto", productId);
        var area = plan.DependenciaId;
        if (producto is not null)
        {
            command.CommandText = "SELECT dependencia_id FROM sisplan.poa_producto WHERE id=@producto AND poa_id=@id";
            var actual = await command.ExecuteScalarAsync(ct);
            if (actual is null) return Results.NotFound();
            area = actual is Guid dependencia ? dependencia : null;
            if (input.DependenciaId is Guid solicitada && solicitada != area)
                return FieldError("dependenciaId", "No se puede cambiar el área de una ficha existente.");
        }
        else if (input.DependenciaId is Guid solicitada)
        {
            if (!await CanUseAreaAsync(id, solicitada, transaction, ct))
                return FieldError("dependenciaId", "El área debe estar activa, inscrita y dentro de tu ámbito.");
            area = solicitada;
        }
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)area ?? DBNull.Value);
        if (principal is not null)
        {
            command.CommandText = "SELECT EXISTS(SELECT FROM sisplan.responsables_poa(@area) WHERE emisor=@emisor AND sujeto=@sujeto)";
            command.Parameters.AddWithValue("emisor", principal.Emisor);
            command.Parameters.AddWithValue("sujeto", principal.Sujeto);
            if (await command.ExecuteScalarAsync(ct) is not true)
                return FieldError("responsablePrincipal", "Elige un responsable activo de la dependencia.");
        }
        else
        {
            command.Parameters.AddWithValue("emisor", NpgsqlDbType.Text, DBNull.Value);
            command.Parameters.AddWithValue("sujeto", NpgsqlDbType.Text, DBNull.Value);
        }

        command.Parameters.AddWithValue("nombre", name);
        command.Parameters.AddWithValue("descripcion", NpgsqlDbType.Text, string.IsNullOrEmpty(descripcion) ? DBNull.Value : descripcion);
        command.CommandText = producto is null ? """
            INSERT INTO sisplan.poa_producto(id, poa_id, nombre, descripcion, responsable_principal_emisor, responsable_principal_sujeto, dependencia_id)
            VALUES (@producto, @id, @nombre, @descripcion, @emisor, @sujeto, @area)
            RETURNING 'borrador'::text
            """ : """
            UPDATE sisplan.poa_producto p SET nombre=@nombre, descripcion=@descripcion,
                responsable_principal_emisor=@emisor, responsable_principal_sujeto=@sujeto
            WHERE p.id=@producto AND p.poa_id=@id AND NOT EXISTS (
                SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=p.id AND f.estado NOT IN ('borrador','observado')
            ) RETURNING coalesce((SELECT estado FROM sisplan.poa_producto_flujo WHERE producto_id=p.id), 'borrador')
            """;
        if (await command.ExecuteScalarAsync(ct) is not string estado)
            return Conflict("El producto no está disponible para editar su ficha.");
        await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = (plan with { Revision = plan.Revision + 1 }).ETag;
        return Results.Json(new Producto(productId, name, estado, Descripcion: descripcion, ResponsablePrincipal: principal, DependenciaId: area),
            statusCode: producto is null ? 201 : 200);
    }

    private static async Task<IResult> SaveActivityAsync(Guid id, Guid activityId, ActivityInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (Name(input.Nombre) is not { } name)
            return FieldError("nombre", "Indica una actividad de hasta 250 caracteres.");
        if (input.Meta?.Length is not (> 0 and <= 17) || !Quantity().IsMatch(input.Meta))
            return FieldError("meta", "Indica una meta mayor o igual a cero con hasta cuatro decimales.");
        if (input.Unidad is not { Length: > 0 and <= 100 } unit || unit.Contains('\0'))
            return FieldError("unidad", "Elige una unidad del catálogo.");
        if (input.Responsable is not { Emisor.Length: > 0 and <= 2048, Sujeto.Length: > 0 and <= 255 } responsible
            || responsible.Emisor.Contains('\0') || responsible.Sujeto.Contains('\0'))
            return FieldError("responsable", "Selecciona un responsable de la dependencia.");
        if (input.Inicio is not { } start || input.Fin is not { } end || end < start)
            return FieldError("fin", "Indica fechas ordenadas de inicio y fin.");
        if (input.Meses is not { Length: 12 } months || months.Any(value => value is not null &&
            (value.Length is not (> 0 and <= 17) || !Quantity().IsMatch(value))))
            return FieldError("meses", "Indica doce valores mensuales; deja en blanco los meses sin programación.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("La programación solo se puede editar en formulación o al recibir observaciones.");
        if (start < plan.Inicio || end > plan.Fin)
            return FieldError("inicio", "Las fechas deben estar dentro de la vigencia del POA.");
        if (months.Where((value, index) => value is not null && (index + 1 < start.Month || index + 1 > end.Month)).Any())
            return FieldError("meses", "Deja en blanco los meses fuera de las fechas de la actividad.");
        var indicador = input.IndicadorOperativo?.Trim();
        var medio = input.MedioVerificacion?.Trim();
        var tareas = input.Tareas?.Trim();
        if (indicador is { Length: > 250 } || indicador?.Contains('\0') == true)
            return FieldError("indicadorOperativo", "Usa hasta 250 caracteres.");
        if (medio is { Length: > 500 } || medio?.Contains('\0') == true)
            return FieldError("medioVerificacion", "Usa hasta 500 caracteres.");
        if (tareas is { Length: > 2000 } || tareas?.Contains('\0') == true)
            return FieldError("tareas", "Usa hasta 2.000 caracteres.");

        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.poa_producto WHERE id=@producto AND poa_id=@id),
                   EXISTS(SELECT FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND activa AND codigo=@unidad),
                   EXISTS(SELECT FROM sisplan.poa_producto p
                          CROSS JOIN LATERAL sisplan.responsables_poa(p.dependencia_id) r
                          WHERE p.id=@producto AND p.poa_id=@id AND r.emisor=@emisor AND r.sujeto=@sujeto);
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("producto", input.ProductoId);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("unidad", unit);
        command.Parameters.AddWithValue("emisor", responsible.Emisor);
        command.Parameters.AddWithValue("sujeto", responsible.Sujeto);
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            await reader.ReadAsync(ct);
            if (!reader.GetBoolean(0))
                return Results.Problem(statusCode: 404, title: "El producto no está disponible en este POA.");
            if (!reader.GetBoolean(1))
                return FieldError("unidad", "Elige una unidad de esta institución.");
            if (!reader.GetBoolean(2))
                return FieldError("responsable", "Elige un responsable activo de la dependencia del producto.");
        }

        command.CommandText = """
            SELECT EXISTS (SELECT FROM sisplan.poa_producto_flujo f WHERE f.poa_id=@id AND f.estado NOT IN ('borrador','observado')
                AND (f.producto_id=@producto OR f.producto_id=(SELECT producto_id FROM sisplan.poa_actividad WHERE id=@origen AND poa_id=@id)))
            """;
        command.Parameters.AddWithValue("origen", activityId);
        if (await command.ExecuteScalarAsync(ct) is true) return Conflict("Solo se pueden editar productos en borrador u observados.");
        var meta = decimal.Parse(input.Meta, CultureInfo.InvariantCulture);
        var values = months.OfType<string>().Select(v => decimal.Parse(v, CultureInfo.InvariantCulture)).ToArray();
        if (!CumplimientoPoa.ReglaValida(input.Regla) || values.Length == 0 ||
            (CumplimientoPoa.TieneFormulaValidada(input.Regla) &&
             (input.Regla == "valor_final" ? values[^1] : values.Sum()) != meta))
            return FieldError("meses", "La meta debe coincidir con la suma de aportes o el último valor programado, según la regla validada.");
        command.Parameters.AddWithValue("regla", input.Regla);
        command.CommandText = """
            INSERT INTO sisplan.poa_actividad(id, poa_id, producto_id, nombre, meta, unidad, responsable_emisor,
                responsable_sujeto, fecha_inicio, fecha_fin, meses, regla, indicador_operativo, medio_verificacion, tareas)
            VALUES (@actividad, @id, @producto, @nombre, @meta, @unidad, @emisor, @sujeto, @inicio, @fin, @meses::jsonb, @regla,
                nullif(@indicador,''), nullif(@medio,''), nullif(@tareas,''))
            ON CONFLICT (id) DO UPDATE SET producto_id=excluded.producto_id, nombre=excluded.nombre,
                meta=excluded.meta, unidad=excluded.unidad, responsable_emisor=excluded.responsable_emisor,
                responsable_sujeto=excluded.responsable_sujeto, fecha_inicio=excluded.fecha_inicio, fecha_fin=excluded.fecha_fin,
                meses=excluded.meses, regla=excluded.regla,
                indicador_operativo=CASE WHEN @indicador IS NULL THEN poa_actividad.indicador_operativo ELSE excluded.indicador_operativo END,
                medio_verificacion=CASE WHEN @medio IS NULL THEN poa_actividad.medio_verificacion ELSE excluded.medio_verificacion END,
                tareas=CASE WHEN @tareas IS NULL THEN poa_actividad.tareas ELSE excluded.tareas END
            WHERE poa_actividad.poa_id=excluded.poa_id AND poa_actividad.institucion_id=excluded.institucion_id
              AND (SELECT p.dependencia_id FROM sisplan.poa_producto p WHERE p.id=poa_actividad.producto_id)
                  IS NOT DISTINCT FROM
                  (SELECT p.dependencia_id FROM sisplan.poa_producto p WHERE p.id=excluded.producto_id)
            RETURNING indicador_operativo, medio_verificacion, tareas
            """;
        command.Parameters.AddWithValue("actividad", activityId);
        command.Parameters.AddWithValue("nombre", name);
        command.Parameters.AddWithValue("meta", meta);
        command.Parameters.AddWithValue("inicio", start);
        command.Parameters.AddWithValue("fin", end);
        command.Parameters.AddWithValue("meses", System.Text.Json.JsonSerializer.Serialize(months));
        command.Parameters.AddWithValue("indicador", NpgsqlDbType.Text, (object?)indicador ?? DBNull.Value);
        command.Parameters.AddWithValue("medio", NpgsqlDbType.Text, (object?)medio ?? DBNull.Value);
        command.Parameters.AddWithValue("tareas", NpgsqlDbType.Text, (object?)tareas ?? DBNull.Value);
        try
        {
            await using var saved = await command.ExecuteReaderAsync(ct);
            if (!await saved.ReadAsync(ct))
                return ActivityUnavailable();
            indicador = saved.IsDBNull(0) ? null : saved.GetString(0);
            medio = saved.IsDBNull(1) ? null : saved.GetString(1);
            tareas = saved.IsDBNull(2) ? null : saved.GetString(2);
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        {
            return ActivityUnavailable();
        }

        await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = (plan with { Revision = plan.Revision + 1 }).ETag;
        return Results.Ok(new Actividad(activityId, input.ProductoId, name,
            meta.ToString(CultureInfo.InvariantCulture), unit, responsible, start, end, months, input.Regla, IndicadorOperativo: indicador, MedioVerificacion: medio, Tareas: tareas));
    }

    private static async Task<IResult> TransitionAsync(Guid id, TransitionInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        var action = input.Accion ?? "";
        if (action is not ("enviar" or "retirar") && !Transitions.ContainsKey(action))
            return FieldError("accion", "Selecciona una transición del POA.");
        var role = source.Activa!.Rol;
        if (action is ("enviar" or "retirar") && role != "ResponsableArea"
            || action == "aprobar_area" && role != "DirectorArea"
            || action == "consolidar" && role != "DirectorPlanificacion"
            || action is not ("enviar" or "retirar" or "aprobar_area" or "consolidar") && !Transitions[action].Any(r => r.Rol == role))
            return Results.Problem(statusCode: 403, title: "El rol activo no puede realizar esta transición.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (plan is null) return Results.NotFound();
        var rule = Transitions.GetValueOrDefault(action)?.FirstOrDefault(r => r.Estado == plan.Estado && r.Rol == role);
        var areaPlan = plan!;
        Guid? selectedArea = null;
        var areaDecision = false;
        if ((action == "retirar") != input.ComposicionId.HasValue)
            return FieldError("composicionId", "Identifica la composición únicamente para retirarla.");
        // La composición se tramita por área; solo consolidar cierra la revisión institucional.
        if (action == "retirar") {
            if (input.DependenciaId is not null && input.DependenciaId != source.Activa.DependenciaId)
                return Results.Problem(statusCode: 403, title: "La composición pertenece a otra área.");
            if (!Editable(plan.Estado) && plan.Estado is not ("en_revision" or "aprobado_area" or "consolidado"))
                return Conflict("El POA ya tiene una resolución definitiva.");
            rule = new Transition(plan.Estado, role, Editable(plan.Estado) ? plan.Estado : "formulacion");
        } else if (Editable(plan.Estado) && action is ("enviar" or "aprobar_area" or "devolver" or "rechazar" or "consolidar")) {
            if (action == "consolidar") {
                if (input.DependenciaId is not null) return Conflict("La consolidación corresponde al expediente completo.");
                rule = new Transition(plan.Estado, role, "consolidado");
            } else if (action == "enviar") {
                if (!plan.MultiArea && input.DependenciaId is not null) return Conflict("Esta transición corresponde al área activa.");
                rule = new Transition(plan.Estado, role, plan.Estado);
                selectedArea = plan.MultiArea ? input.DependenciaId : plan.DependenciaId;
            } else {
                if (role != "DirectorArea") return Results.Problem(statusCode: 403, title: "La decisión de composición corresponde al Director de Área.");
                if (!plan.MultiArea && input.DependenciaId is not null) return Conflict("Esta transición corresponde al área activa.");
                selectedArea = plan.MultiArea ? input.DependenciaId : plan.DependenciaId;
                if (selectedArea is not Guid area)
                    return Conflict("Selecciona el área cuya composición se tramitará.");
                areaPlan = plan with { DependenciaId = area };
                rule = new Transition(plan.Estado, role, plan.Estado, action is "devolver" or "rechazar");
                areaDecision = true;
            }
        } else if (plan.Estado == "en_revision" && action is ("aprobar_area" or "devolver" or "rechazar") && role == "DirectorArea") {
            if (!plan.MultiArea && input.DependenciaId is not null) return Conflict("Esta transición corresponde al área activa.");
            selectedArea = plan.MultiArea ? input.DependenciaId : plan.DependenciaId;
            if (selectedArea is null) return Conflict("Selecciona el área cuya composición se tramitará.");
            areaPlan = plan with { DependenciaId = selectedArea };
            rule = new Transition(plan.Estado, role, plan.Estado, action is "devolver" or "rechazar");
            areaDecision = action != "aprobar_area";
        } else if (input.DependenciaId is not null) {
            return Conflict("Esta transición corresponde al expediente completo.");
        }
        if (rule is null)
            return Conflict("La transición no está disponible en el estado actual del POA.");
        if (action is ("enviar" or "aprobar_area" or "devolver" or "rechazar") && role is ("ResponsableArea" or "DirectorArea")) {
            var area = selectedArea ?? plan!.DependenciaId;
            if (area is null || source.Activa!.DependenciaId != area)
                return Results.Problem(statusCode: 403, title: "La composición pertenece a otra área.");
            selectedArea = area;
            areaPlan = plan with { DependenciaId = area };
        }
        var reason = input.Motivo?.Trim();
        if ((rule.Motivo && string.IsNullOrEmpty(reason)) || reason is { Length: > 1000 } || reason?.Contains('\0') == true)
            return FieldError("motivo", "Indica un motivo de hasta 1.000 caracteres para la decisión.");

        if (action != "enviar" && input.Versiones is not null)
            return Conflict("Los cambios de selección deben enviarse como una nueva composición para aprobación.");

        if (action is "enviar" or "aprobar_area" or "consolidar" or "aprobar" or "publicar" || areaDecision) {
            var compositionError = await ApplyCompositionAsync(areaPlan, action, input.Versiones, reason, transaction, ct, selectedArea, areaDecision);
            if (compositionError is not null) return compositionError;
        }

        if (action == "retirar") {
            await using var withdraw = new NpgsqlCommand("""
                UPDATE sisplan.poa_composicion_area SET estado='retirada',revision=revision+1
                WHERE poa_id=@id AND id=@solicitud AND sisplan.puede_retirar_composicion(id)
                """, source.Conexion, transaction);
            withdraw.Parameters.AddWithValue("id", id);
            withdraw.Parameters.AddWithValue("solicitud", input.ComposicionId!.Value);
            if (await withdraw.ExecuteNonQueryAsync(ct) != 1)
                return Conflict("Solo quien presentó la composición vigente puede retirarla antes de la decisión definitiva.");
            if (string.IsNullOrEmpty(reason)) reason = "Composición retirada por quien la presentó.";
        }

        var updated = await AdvanceAsync(plan!, rule.Destino, transaction, ct);
        await using var add = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_transicion(id, poa_id, revision, accion, estado_anterior, estado_nuevo, motivo, composicion_id)
            VALUES (@evento, @id, @revision, @accion, @previo, @nuevo, @motivo, @composicion)
            """, source.Conexion, transaction);
        add.Parameters.AddWithValue("composicion", NpgsqlDbType.Uuid, (object?)input.ComposicionId ?? DBNull.Value);
        add.Parameters.AddWithValue("evento", Guid.NewGuid());
        add.Parameters.AddWithValue("id", id);
        add.Parameters.AddWithValue("revision", updated.Revision);
        add.Parameters.AddWithValue("accion", action);
        add.Parameters.AddWithValue("previo", plan!.Estado);
        add.Parameters.AddWithValue("nuevo", updated.Estado);
        add.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)reason ?? DBNull.Value);
        await add.ExecuteNonQueryAsync(ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.Ok(updated);
    }

    private static async Task<(Plan? Plan, IResult? Error)> LockedPlanAsync(Guid id, HttpRequest request,
        NpgsqlConnection connection, NpgsqlTransaction transaction, CancellationToken ct)
    {
        var tag = request.Headers.IfMatch.ToString();
        if (string.IsNullOrEmpty(tag))
            return (null, Results.Problem(statusCode: 428, title: "Envía el ETag vigente del POA."));
        var plan = await ReadPlanAsync(connection, transaction, id, true, ct);
        if (plan is null)
            return (null, MissingPlan());
        if (plan.ETag != tag)
            return (null, Results.Problem(statusCode: 412, title: "La programación cambió. Consulta la revisión vigente."));
        return (plan, null);
    }

    private static async Task<Plan?> ReadPlanAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        Guid id, bool write, CancellationToken ct)
    {
        const string sql = """
            SELECT id, anio, estado, fecha_inicio, fecha_fin,
                coalesce(sisplan.dependencia_actual(), dependencia_id), revision, formulacion_multi_area
            FROM sisplan.poa WHERE id=@id
            """;
        await using var command = new NpgsqlCommand(write ? sql + " FOR UPDATE" : sql, connection, transaction);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new(reader.GetGuid(0), reader.GetInt32(1), reader.GetString(2), reader.GetFieldValue<DateOnly>(3),
                reader.GetFieldValue<DateOnly>(4), reader.IsDBNull(5) ? null : reader.GetGuid(5),
                null, reader.GetInt64(6), reader.GetBoolean(7))
            : null;
    }

    private static async Task<Plan> AdvanceAsync(Plan plan, string state, NpgsqlTransaction transaction, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("""
            UPDATE sisplan.poa SET estado=@estado, revision=revision+1 WHERE id=@id
            """, transaction.Connection, transaction);
        command.Parameters.AddWithValue("estado", state);
        command.Parameters.AddWithValue("id", plan.Id);
        await command.ExecuteNonQueryAsync(ct);
        return plan with { Estado = state, Revision = plan.Revision + 1 };
    }

    private static bool Editable(string state) => state is "borrador" or "formulacion" or "observado";
    private static bool Formulator(string role) => role is "AnalistaPlanificacion" or "Planificador" or "ResponsableArea" or "DirectorPlanificacion";
    private static string? Name(string? value) => value?.Trim() is { Length: > 0 and <= 250 } trimmed && !trimmed.Contains('\0') ? trimmed : null;
    private static IResult MissingPlan() => Results.Problem(statusCode: 404, title: "El POA no está disponible en este ámbito.");
    private static IResult ActivityUnavailable() => Results.Problem(statusCode: 409, title: "El identificador de actividad ya está en uso.");
    private static IResult Conflict(string title) => Results.Problem(statusCode: 409, title: title);
    private static IResult FieldError(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] }, statusCode: 422);

    [GeneratedRegex(@"\A[0-9]{1,12}(\.[0-9]{1,4})?\z")]
    private static partial Regex Quantity();
}
