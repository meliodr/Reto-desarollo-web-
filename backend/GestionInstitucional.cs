using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

// RF-004 y RF-008. El contexto de sesión delimita la administración de la
// institución activa. Solo el alta admite una referencia externa del directorio.
internal static class GestionInstitucional
{
    private sealed record Configuracion(Guid Id, long? Revision, bool? Activa, bool? Pei, bool? Poa,
        DateOnly? Desde, DateOnly? Hasta, bool? Suspendida, string? Zona, string? Motivo);
    private sealed record Generica(string? Nombre, string? Administrador, string[]? Areas);
    private sealed record Propuesta(string? Tipo, string? Codigo, string? Nombre, string? Valor,
        bool? Activo, long? Revision, string? Motivo);
    private sealed record Respuesta(string? Comentario, bool? Aprobar);

    public static void MapGestionInstitucional(this RouteGroupBuilder api)
    {
        var instituciones = api.MapGroup("/administracion/instituciones").RequireAuthorization("AprobarAccesos");
        instituciones.MapGet("", LeerInstitucion);
        instituciones.MapPost("/generica", CrearGenerica);
        instituciones.MapPost("", (Configuracion input, SesionInstitucional s, CancellationToken ct) =>
            GuardarConfiguracion(input, s, true, ct));
        instituciones.MapPut("", (Configuracion input, SesionInstitucional s, CancellationToken ct) =>
            GuardarConfiguracion(input, s, false, ct));

        var catalogos = api.MapGroup("/administracion/catalogos");
        catalogos.MapGet("", LeerCatalogo);
        catalogos.MapPost("", Proponer).RequireAuthorization("AdministrarAccesos");
        catalogos.MapPost("/{id:guid}/consulta", (Guid id, Respuesta input, SesionInstitucional s, CancellationToken ct) =>
            Resolver(id, input, s, true, ct));
        catalogos.MapPost("/{id:guid}/decision", (Guid id, Respuesta input, SesionInstitucional s, CancellationToken ct) =>
            Resolver(id, input, s, false, ct)).RequireAuthorization("AprobarAccesos");
        api.MapGet("/catalogos-vigentes", async (SesionInstitucional s, CancellationToken ct) =>
        {
            await using var cmd = s.CreateCommand("""
                SELECT coalesce(jsonb_agg(jsonb_build_object('tipo',tipo,'codigo',codigo,'nombre',nombre,'valor',valor)
                    ORDER BY tipo,codigo),'[]')::text FROM sisplan.valores_catalogo
                WHERE institucion_id=sisplan.institucion_actual() AND activo
                """);
            return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
        });
    }

    private static async Task<IResult> LeerInstitucion(SesionInstitucional s, CancellationToken ct)
    {
        await using var cmd = s.CreateCommand("""
            SELECT jsonb_build_object('actual',jsonb_build_object('id',i.id,'nombre',i.nombre,'revision',i.revision,
                'activa',i.activa,'pei',i.pei_habilitado,'poa',i.poa_habilitado,'zona',i.zona,
                'desde',i.suscripcion_desde,'hasta',i.suscripcion_hasta,'suspendida',i.suscripcion_suspendida,
                'vigente',sisplan.institucion_vigente(i),'motivo',i.motivo),
                'administradores',(SELECT coalesce(jsonb_agg(jsonb_build_object('sujeto',m.sujeto,
                    'nombre',coalesce(l.nombre,m.sujeto)) ORDER BY l.nombre,m.sujeto),'[]')
                    FROM sisplan.membresia m LEFT JOIN sisplan.directorio_laboral l USING(institucion_id,emisor,sujeto)
                    LEFT JOIN sisplan.dependencia d ON d.institucion_id=l.institucion_id AND d.id=l.dependencia_id
                    WHERE m.institucion_id=i.id AND m.emisor=current_setting('sisplan.emisor')
                      AND m.rol='AdministradorInstitucional' AND m.activa AND NOT m.solo_lectura AND coalesce(l.activo AND d.activa, NOT m.desde_directorio)),
                'disponibles',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.nombre,f.id),'[]')
                    FROM sisplan.instituciones_disponibles() f))::text
            FROM sisplan.institucion i WHERE i.id=sisplan.institucion_actual()
            """);
        return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> CrearGenerica(Generica c, SesionInstitucional s, CancellationToken ct)
    {
        if (!Valido(c.Nombre, 250) || !Valido(c.Administrador, 500) || c.Areas is not { Length: >= 1 and <= 30 }
            || c.Areas.Any(a => !Valido(a, 150)))
            return Invalid("Indica el nombre, una cuenta administradora activa y entre 1 y 30 áreas.");
        using var cmd = s.CreateCommand("SELECT sisplan.crear_institucion_generica(@nombre,@admin,@areas)");
        cmd.Parameters.AddWithValue("nombre", c.Nombre!.Trim());
        cmd.Parameters.AddWithValue("admin", c.Administrador!);
        cmd.Parameters.AddWithValue("areas", c.Areas.Select(a => a.Trim()).ToArray());
        try
        {
            if (await cmd.ExecuteScalarAsync(ct) is not Guid id)
                return Conflict("El nombre ya está registrado o la cuenta administradora no está disponible.");
            return Results.Json(new { id, revision = 1 }, statusCode: 201);
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            return Invalid("Revisa los nombres de las áreas. No pueden repetirse.");
        }
    }

    private static async Task<IResult> GuardarConfiguracion(Configuracion c, SesionInstitucional s, bool alta, CancellationToken ct)
    {
        if (!alta && c.Id != s.Activa!.Id) return Results.Forbid();
        if (c.Id == Guid.Empty || c.Revision is null or < 0 || alta != (c.Revision == 0) ||
            c.Activa is null || c.Pei is null || c.Poa is null || c.Suspendida is null ||
            c.Desde > c.Hasta || !Valido(c.Zona, 100) || !Valido(c.Motivo))
            return Invalid("Revisa la institución, la revisión, los módulos, la vigencia, la zona y el motivo.");
        await using var cmd = s.CreateCommand("""
            SELECT sisplan.configurar_institucion(@id,@revision,@activa,@pei,@poa,@desde,@hasta,@suspendida,@zona,@motivo)
            """);
        cmd.Parameters.AddWithValue("id", c.Id);
        cmd.Parameters.AddWithValue("revision", c.Revision.Value);
        cmd.Parameters.AddWithValue("activa", c.Activa.Value);
        cmd.Parameters.AddWithValue("pei", c.Pei.Value);
        cmd.Parameters.AddWithValue("poa", c.Poa.Value);
        cmd.Parameters.AddWithValue("desde", NpgsqlDbType.Date, (object?)c.Desde ?? DBNull.Value);
        cmd.Parameters.AddWithValue("hasta", NpgsqlDbType.Date, (object?)c.Hasta ?? DBNull.Value);
        cmd.Parameters.AddWithValue("suspendida", c.Suspendida.Value);
        cmd.Parameters.AddWithValue("zona", c.Zona!.Trim());
        cmd.Parameters.AddWithValue("motivo", c.Motivo!.Trim());
        try
        {
            if (await cmd.ExecuteScalarAsync(ct) is not long revision)
                return Conflict("El alta ya existe, la fuente no está disponible o la revisión cambió. Actualiza los datos.");
            return Results.Json(new { c.Id, revision }, statusCode: alta ? 201 : 200);
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            return Invalid("Indica fechas válidas y una zona horaria reconocida, por ejemplo America/Santo_Domingo.");
        }
    }

    private static async Task<IResult> LeerCatalogo(SesionInstitucional s, CancellationToken ct)
    {
        if (s.Activa!.Rol is not ("AdministradorInstitucional" or "DirectorPlanificacion" or "SuperAdministrador" or "Auditor"))
            return Results.Forbid();
        await using var cmd = s.CreateCommand("""
            SELECT jsonb_build_object('valores',(SELECT coalesce(jsonb_agg(jsonb_build_object(
                'tipo',tipo,'codigo',codigo,'nombre',nombre,'valor',valor,'activo',activo,'revision',revision)
                ORDER BY tipo,codigo),'[]') FROM sisplan.valores_catalogo WHERE institucion_id=sisplan.institucion_actual()),
                'solicitudes',(SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id',id,'tipo',tipo,'codigo',codigo,'nombre',nombre,'valor',valor,'activo',activo,
                'anterior',anterior,'motivo',motivo,'estado',estado,'creadaEn',creada_en,
                'solicitante',solicitante_sujeto,'consulta',consulta,'consultadaEn',consultada_en,'consultor',consulta_sujeto,
                'decision',decision,'decididaEn',decidida_en,'decisor',decision_sujeto)
                ORDER BY (estado IN ('pendiente','consultada')) DESC,creada_en DESC,id),'[]')
                FROM sisplan.solicitud_catalogo WHERE institucion_id=sisplan.institucion_actual()))::text
            """);
        return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Proponer(Propuesta p, SesionInstitucional s, CancellationToken ct)
    {
        if (p.Tipo is not ("unidad" or "insumo" or "parametro") || !Valido(p.Nombre, 250) ||
            !Valido(p.Codigo, 80) || !Valido(p.Motivo) || p.Revision is null or < 0 || p.Activo is null ||
            (p.Tipo == "parametro" ? !Valido(p.Valor, 500) : p.Valor is not null))
            return Invalid("Completa tipo, código, nombre, motivo y, para los parámetros, el valor.");
        var codigo = p.Codigo!.Trim();
        if (p.Revision == 0 && (!p.Activo.Value ||
            !System.Text.RegularExpressions.Regex.IsMatch(codigo, "^[a-z0-9][a-z0-9_-]{0,79}$")))
            return Invalid("El alta requiere un código activo en minúsculas, sin espacios, que comience por letra o número.");
        await using var cmd = s.CreateCommand("""
            SELECT sisplan.proponer_catalogo(@tipo,@codigo,@nombre,@valor,@activo,@revision,@motivo)
            """);
        cmd.Parameters.AddWithValue("tipo", p.Tipo);
        cmd.Parameters.AddWithValue("codigo", codigo);
        cmd.Parameters.AddWithValue("nombre", p.Nombre!.Trim());
        cmd.Parameters.AddWithValue("valor", NpgsqlDbType.Text, (object?)p.Valor?.Trim() ?? DBNull.Value);
        cmd.Parameters.AddWithValue("activo", p.Activo.Value);
        cmd.Parameters.AddWithValue("revision", p.Revision.Value);
        cmd.Parameters.AddWithValue("motivo", p.Motivo!.Trim());
        return await cmd.ExecuteScalarAsync(ct) is Guid id
            ? Results.Json(new { id, estado = "pendiente" }, statusCode: 201)
            : Conflict("Hay una propuesta abierta, la revisión cambió o no se indicó ningún cambio.");
    }

    private static async Task<IResult> Resolver(Guid id, Respuesta input, SesionInstitucional s, bool consulta, CancellationToken ct)
    {
        if (consulta && s.Activa!.Rol != "DirectorPlanificacion") return Results.Forbid();
        if (!Valido(input.Comentario) || consulta != (input.Aprobar is null))
            return Invalid("Indica un comentario y, solo para la decisión final, si se aprueba o rechaza.");
        await using var cmd = s.CreateCommand("SELECT sisplan.resolver_catalogo(@id,@comentario,@aprobar)");
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("comentario", input.Comentario!.Trim());
        cmd.Parameters.AddWithValue("aprobar", NpgsqlDbType.Boolean, (object?)input.Aprobar ?? DBNull.Value);
        return await cmd.ExecuteScalarAsync(ct) is string estado
            ? Results.Ok(new { id, estado })
            : Conflict("La propuesta no está en la etapa requerida o cambió la revisión del valor.");
    }

    private static bool Valido(string? text, int max = 1000) =>
        !string.IsNullOrWhiteSpace(text) && text.Length <= max && !text.Contains('\0');
    private static IResult Invalid(string title) => Results.Problem(statusCode: 422, title: title);
    private static IResult Conflict(string title) => Results.Problem(statusCode: 409, title: title);
}
