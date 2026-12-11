using System.Globalization;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record Plan(Guid Id, int Anio, string Estado, DateOnly Inicio, DateOnly Fin,
        Guid? DependenciaId, string? PresupuestoReferencia, long Revision)
    {
        public string ETag => $"\"{Id:N}-r{Revision.ToString(CultureInfo.InvariantCulture)}\"";
    }

    private sealed record Responsable(string Emisor, string Sujeto);
    private sealed record Producto(Guid Id, string Nombre);
    private sealed record Actividad(Guid Id, Guid ProductoId, string Nombre, string Meta, string Unidad,
        Responsable Responsable, DateOnly Inicio, DateOnly Fin);
    private sealed record Evento(string Accion, string EstadoAnterior, string EstadoNuevo, long Revision,
        string? Motivo, string Sujeto, DateTime Fecha);
    private sealed record AreaInput(Guid DependenciaId);
    private sealed record ProductInput(string? Nombre);
    private sealed record ActivityInput(Guid ProductoId, string? Nombre, string? Meta, string? Unidad,
        Responsable? Responsable, DateOnly? Inicio, DateOnly? Fin);
    private sealed record TransitionInput(string? Accion, string? Motivo);
    private sealed record Transition(string Estado, string Rol, string Destino, bool Motivo = false);

    private static readonly Dictionary<string, Transition[]> Transitions = new(StringComparer.Ordinal)
    {
        ["aprobar_area"] = [new("en_revision", "DirectorArea", "aprobado_area")],
        ["consolidar"] = [new("aprobado_area", "DirectorPlanificacion", "consolidado")],
        ["aprobar"] = [new("consolidado", "MaximaAutoridad", "aprobado")],
        ["publicar"] = [new("aprobado", "DirectorPlanificacion", "publicado")],
        ["devolver"] = [
            new("en_revision", "DirectorArea", "observado", true),
            new("aprobado_area", "DirectorPlanificacion", "observado", true),
            new("consolidado", "MaximaAutoridad", "observado", true),
        ],
        ["rechazar"] = [
            new("en_revision", "DirectorArea", "rechazado", true),
            new("consolidado", "MaximaAutoridad", "rechazado", true),
        ],
    };

    public static void MapPoaProgramacion(this RouteGroupBuilder api)
    {
        var plans = api.MapGroup("/poas/{id:guid}");
        plans.MapGet("/programacion", ReadAsync);
        plans.MapPut("/dependencia", AssignAreaAsync).RequireAuthorization("FormularPoa");
        plans.MapPost("/productos", CreateProductAsync).RequireAuthorization("FormularPoa");
        plans.MapPut("/actividades/{activityId:guid}", SaveActivityAsync).RequireAuthorization("FormularPoa");
        plans.MapGet("/avances", ListarAvancesAsync);
        plans.MapGet("/seguimiento", ConsultarSeguimientoPoaAsync);
        plans.MapGet("/informe.xlsx", DescargarInformePoaAsync);
        plans.MapPut("/actividades/{activityId:guid}/avances/{avanceId:guid}", RegistrarAvanceAsync);
        plans.MapPut("/actividades/{activityId:guid}/avances/{avanceId:guid}/revision", RevisarAvanceAsync);
        plans.MapPost("/transiciones", TransitionAsync).RequireAuthorization("TransitarPoa");
    }

    private static async Task<IResult> ReadAsync(Guid id, HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        await using var transaction = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var plan = await ReadPlanAsync(source.Conexion, transaction, id, false, ct);
        if (plan is null)
            return MissingPlan();

        const string sql = """
            SELECT id, nombre FROM sisplan.poa_producto WHERE poa_id=@id ORDER BY nombre, id;
            SELECT id, producto_id, nombre, meta, unidad, responsable_emisor, responsable_sujeto, fecha_inicio, fecha_fin
                FROM sisplan.poa_actividad WHERE poa_id=@id ORDER BY fecha_inicio, nombre, id;
            SELECT accion, estado_anterior, estado_nuevo, revision, motivo, sujeto, registrada_en
                FROM sisplan.poa_transicion WHERE poa_id=@id ORDER BY revision DESC;
            SELECT emisor, sujeto FROM sisplan.responsables_poa(@area);
            """;
        await using var command = new NpgsqlCommand(sql, source.Conexion, transaction);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)plan.DependenciaId ?? DBNull.Value);
        var productos = new List<Producto>();
        var actividades = new List<Actividad>();
        var historial = new List<Evento>();
        var responsables = new List<Responsable>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
                productos.Add(new(reader.GetGuid(0), reader.GetString(1)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                actividades.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2),
                    reader.GetDecimal(3).ToString(CultureInfo.InvariantCulture), reader.GetString(4),
                    new(reader.GetString(5), reader.GetString(6)),
                    reader.GetFieldValue<DateOnly>(7), reader.GetFieldValue<DateOnly>(8)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                historial.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt64(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5), reader.GetDateTime(6)));
            await reader.NextResultAsync(ct);
            while (await reader.ReadAsync(ct))
                responsables.Add(new(reader.GetString(0), reader.GetString(1)));
        }
        await transaction.CommitAsync(ct);
        response.Headers.ETag = plan.ETag;
        var asignadas = actividades.Where(a => source.Activa!.Rol == "ResponsableArea"
            && a.Responsable.Emisor == source.Emisor && a.Responsable.Sujeto == source.Sujeto).Select(a => a.Id);
        return Results.Ok(new { plan, productos, actividades, historial, responsables, actividadesAsignadas = asignadas });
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
            command.CommandText = "UPDATE sisplan.poa SET dependencia_id=@area, revision=revision+1 WHERE id=@id";
            await command.ExecuteNonQueryAsync(ct);
            updated = plan with { DependenciaId = input.DependenciaId, Revision = plan.Revision + 1 };
        }
        await transaction.CommitAsync(ct);
        response.Headers.ETag = updated.ETag;
        return Results.Ok(updated);
    }

    private static async Task<IResult> CreateProductAsync(Guid id, ProductInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (Name(input.Nombre) is not { } name)
            return FieldError("nombre", "Indica un nombre de producto de hasta 250 caracteres.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("La programación solo se puede editar en formulación o al recibir observaciones.");

        var product = new Producto(Guid.NewGuid(), name);
        await using var command = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_producto(id, poa_id, nombre) VALUES (@producto, @id, @nombre)
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("producto", product.Id);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("nombre", product.Nombre);
        await command.ExecuteNonQueryAsync(ct);
        await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = (plan with { Revision = plan.Revision + 1 }).ETag;
        return Results.Json(product, statusCode: 201);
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

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        if (!Editable(plan!.Estado))
            return Conflict("La programación solo se puede editar en formulación o al recibir observaciones.");
        if (start < plan.Inicio || end > plan.Fin)
            return FieldError("inicio", "Las fechas deben estar dentro de la vigencia del POA.");

        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.poa_producto WHERE id=@producto AND poa_id=@id),
                   EXISTS(SELECT FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND codigo=@unidad),
                   EXISTS(SELECT FROM sisplan.responsables_poa(@area) WHERE emisor=@emisor AND sujeto=@sujeto);
            """, source.Conexion, transaction);
        command.Parameters.AddWithValue("producto", input.ProductoId);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)plan.DependenciaId ?? DBNull.Value);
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
                return FieldError("responsable", "Elige un responsable activo de la dependencia del POA.");
        }

        var meta = decimal.Parse(input.Meta, CultureInfo.InvariantCulture);
        command.CommandText = """
            INSERT INTO sisplan.poa_actividad(id, poa_id, producto_id, nombre, meta, unidad, responsable_emisor,
                responsable_sujeto, fecha_inicio, fecha_fin)
            VALUES (@actividad, @id, @producto, @nombre, @meta, @unidad, @emisor, @sujeto, @inicio, @fin)
            ON CONFLICT (id) DO UPDATE SET producto_id=excluded.producto_id, nombre=excluded.nombre,
                meta=excluded.meta, unidad=excluded.unidad, responsable_emisor=excluded.responsable_emisor,
                responsable_sujeto=excluded.responsable_sujeto, fecha_inicio=excluded.fecha_inicio, fecha_fin=excluded.fecha_fin
            WHERE poa_actividad.poa_id=excluded.poa_id AND poa_actividad.institucion_id=excluded.institucion_id
            """;
        command.Parameters.AddWithValue("actividad", activityId);
        command.Parameters.AddWithValue("nombre", name);
        command.Parameters.AddWithValue("meta", meta);
        command.Parameters.AddWithValue("inicio", start);
        command.Parameters.AddWithValue("fin", end);
        try
        {
            if (await command.ExecuteNonQueryAsync(ct) == 0)
                return ActivityUnavailable();
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        {
            return ActivityUnavailable();
        }

        await AdvanceAsync(plan, plan.Estado, transaction, ct);
        await transaction.CommitAsync(ct);
        response.Headers.ETag = (plan with { Revision = plan.Revision + 1 }).ETag;
        return Results.Ok(new Actividad(activityId, input.ProductoId, name,
            meta.ToString(CultureInfo.InvariantCulture), unit, responsible, start, end));
    }

    private static async Task<IResult> TransitionAsync(Guid id, TransitionInput input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        var action = input.Accion ?? "";
        if (action != "enviar" && !Transitions.ContainsKey(action))
            return FieldError("accion", "Selecciona una transición del POA.");
        var role = source.Activa!.Rol;
        var rules = action == "enviar"
            ? new[] { new Transition("borrador", role, "en_revision"), new("formulacion", role, "en_revision"), new("observado", role, "en_revision") }
            : Transitions[action];
        if (action == "enviar" ? !Formulator(role) : !rules.Any(r => r.Rol == role))
            return Results.Problem(statusCode: 403, title: "El rol activo no puede realizar esta transición.");

        await using var transaction = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, transaction, ct);
        if (error is not null)
            return error;
        var rule = rules.FirstOrDefault(r => r.Estado == plan!.Estado && r.Rol == role);
        if (rule is null)
            return Conflict("La transición no está disponible en el estado actual del POA.");
        var reason = input.Motivo?.Trim();
        if ((rule.Motivo && string.IsNullOrEmpty(reason)) || reason is { Length: > 1000 } || reason?.Contains('\0') == true)
            return FieldError("motivo", "Indica un motivo de hasta 1.000 caracteres para la decisión.");

        if (action == "enviar")
        {
            await using var check = new NpgsqlCommand("""
                SELECT EXISTS(SELECT FROM sisplan.poa_producto WHERE poa_id=@id)
                    AND NOT EXISTS (
                        SELECT FROM sisplan.poa_producto p WHERE p.poa_id=@id AND NOT EXISTS (
                            SELECT FROM sisplan.poa_actividad a WHERE a.poa_id=p.poa_id AND a.producto_id=p.id
                        )
                    )
                    AND NOT EXISTS (
                        SELECT FROM sisplan.poa_actividad a WHERE a.poa_id=@id AND NOT EXISTS (
                            SELECT FROM sisplan.responsables_poa(@area) r
                            WHERE r.emisor=a.responsable_emisor AND r.sujeto=a.responsable_sujeto
                        )
                    )
                """, source.Conexion, transaction);
            check.Parameters.AddWithValue("id", id);
            check.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)plan!.DependenciaId ?? DBNull.Value);
            if (await check.ExecuteScalarAsync(ct) is not true)
                return Conflict("Asigna una dependencia y programa al menos una actividad por producto con un responsable activo.");
        }

        var updated = await AdvanceAsync(plan!, rule.Destino, transaction, ct);
        await using var add = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_transicion(id, poa_id, revision, accion, estado_anterior, estado_nuevo, motivo)
            VALUES (@evento, @id, @revision, @accion, @previo, @nuevo, @motivo)
            """, source.Conexion, transaction);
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
            SELECT id, anio, estado, fecha_inicio, fecha_fin, dependencia_id, presupuesto_referencia, revision
            FROM sisplan.poa WHERE id=@id
            """;
        await using var command = new NpgsqlCommand(write ? sql + " FOR UPDATE" : sql, connection, transaction);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new(reader.GetGuid(0), reader.GetInt32(1), reader.GetString(2), reader.GetFieldValue<DateOnly>(3),
                reader.GetFieldValue<DateOnly>(4), reader.IsDBNull(5) ? null : reader.GetGuid(5),
                reader.IsDBNull(6) ? null : reader.GetDecimal(6).ToString("0.00", CultureInfo.InvariantCulture), reader.GetInt64(7))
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
