using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Npgsql;
using Sisplan.Api;

var migrate = args.Length == 1 && args[0] == "--migrate";
var routes = args.Length == 1 && args[0] == "--rutas";
if (args.Length != 0 && !migrate && !routes)
{
    Console.Error.WriteLine("Uso: Sisplan.Api [--migrate|--rutas]");
    return 2;
}

var builder = WebApplication.CreateBuilder(Array.Empty<string>());
if (!builder.Environment.IsDevelopment())
{
    Console.Error.WriteLine("Este incremento local requiere ASPNETCORE_ENVIRONMENT=Development.");
    return 1;
}

var connectionString = builder.Configuration.GetConnectionString(migrate ? "SisplanMigraciones" : "Sisplan");
if (string.IsNullOrWhiteSpace(connectionString))
{
    Console.Error.WriteLine(migrate ? "Configura ConnectionStrings__SisplanMigraciones." : "Configura ConnectionStrings__Sisplan.");
    return 1;
}

// Conserva las fechas de DateOnly como fechas literales de PostgreSQL.
AppContext.SetSwitch("Npgsql.DisableDateTimeInfinityConversions", true);

if (migrate)
{
    try
    {
        await using var migrationSource = NpgsqlDataSource.Create(connectionString);
        await SchemaMigrator.ApplyAsync(migrationSource);
    }
    catch (NpgsqlException exception)
    {
        var reason = exception is PostgresException postgres ? $" PostgreSQL devolvió {postgres.SqlState}." : "";
        Console.Error.WriteLine($"No se pudieron aplicar las migraciones de SISPLAN.{reason} Revisa la conexión y los permisos de PostgreSQL.");
        return 1;
    }
    Console.WriteLine("Migraciones de SISPLAN aplicadas.");
    return 0;
}

var port = builder.Configuration.GetValue("Sisplan:Puerto", 5080);
if (port is < 1 or > 65535)
{
    Console.Error.WriteLine("Sisplan__Puerto debe indicar un puerto TCP entre 1 y 65535.");
    return 1;
}

builder.WebHost.PreferHostingUrls(false);
builder.WebHost.ConfigureKestrel(options =>
{
    options.Configure(new ConfigurationBuilder().Build(), reloadOnChange: false);
    options.Listen(IPAddress.Loopback, port, endpoint => endpoint.Protocols = HttpProtocols.Http1);
    options.Limits.MaxRequestBodySize = 128 * 1024;
});
var oidc = AccesoInstitucional.From(builder.Configuration);
AccesoInstitucional.Configure(builder, oidc);
builder.Services.AddProblemDetails();
// El enlazador de JSON devuelve 400/415 ante entradas inválidas también en Development.
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);
var pool = new NpgsqlConnectionStringBuilder(connectionString);
if (pool.NoResetOnClose || pool.Multiplexing)
{
    Console.Error.WriteLine("La API requiere conexiones con reinicio de sesión y sin multiplexación.");
    return 1;
}
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(pool.ConnectionString));
builder.Services.AddScoped<SesionInstitucional>();
builder.Services.AddScoped<PeiRepository>();
builder.Services.AddScoped<EjeRepository>();
builder.Services.AddScoped<ObjetivoRepository>();
builder.Services.AddScoped<RiesgoEstrategicoRepository>();
builder.Services.AddScoped<MapaEstrategicoRepository>();
builder.Services.AddScoped<IndicadorRepository>();
builder.Services.AddScoped<FlujoPeiRepository>();

var app = builder.Build();
if (!routes) await SesionInstitucional.VerificarCuentaAsync(app.Services.GetRequiredService<NpgsqlDataSource>());
app.UseExceptionHandler();
app.Use(async (context, next) =>
{
    context.Response.Headers.CacheControl = "no-store";
    var remote = context.Connection.RemoteIpAddress;
    var local = context.Connection.LocalIpAddress;
    var origin = context.Request.Headers.Origin.ToString();
    if (remote is null || local is null || !IPAddress.IsLoopback(remote) || !IPAddress.IsLoopback(local)
        || !IsLocalHost(context.Request.Host.Host) || !IsLocalOrigin(origin))
    {
        await Results.Problem(statusCode: 403, title: "La API de borradores solo está disponible en el entorno local.").ExecuteAsync(context);
        return;
    }

    try
    {
        if (context.GetEndpoint()?.Metadata.GetMetadata<LimiteCarga>() is { } carga
            && context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limite)
        {
            limite.MaxRequestBodySize = carga.MaxBytes;
            if (context.Request.ContentLength > carga.MaxBytes)
            {
                context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                return;
            }
        }
        await next(context);
    }
    catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.InsufficientPrivilege && !context.Response.HasStarted)
    {
        await Results.Problem(statusCode: 403, title: "La operación excede los permisos del ámbito activo.").ExecuteAsync(context);
    }
    catch (PostgresException error) when (error.ConstraintName == "pei_expediente_unico" && !context.Response.HasStarted)
    {
        await Results.Problem(statusCode: 409, detail: "Ya existe un PEI para esta vigencia. Continúa desde la lista de planes.").ExecuteAsync(context);
    }
    catch (PostgresException error) when (error.ConstraintName == "unidad_vigente" && !context.Response.HasStarted)
    {
        await Results.Problem(statusCode: 422, title: "La unidad se desactivó. Selecciona una unidad vigente.").ExecuteAsync(context);
    }
    catch (NpgsqlException) when (!context.Response.HasStarted)
    {
        app.Logger.LogWarning("No se pudo completar una operación PostgreSQL de SISPLAN.");
        await Results.Problem(statusCode: 503, title: "La base de datos de SISPLAN no está disponible.").ExecuteAsync(context);
    }
});

app.UseAuthentication();
app.UseMiddleware<ContextoInstitucionalMiddleware>();
app.UseAuthorization();
app.MapGet("/api/configuracion", () => Results.Ok(new
{
    Oidc = new { oidc.Url, oidc.Realm, oidc.ClientId },
}));
var api = app.MapGroup("/api/v1").RequireAuthorization("LeerPlanes");
api.MapInstitucional();
api.MapGestionInstitucional();
api.MapAdministracionAcceso();
api.MapGet("/bandeja", Bandeja.Listar);
api.MapCalendario();
api.MapVentanasFormulacion();
var pei = api.MapGroup("").WithMetadata(new RequiereModulo(Pei: true));
pei.MapEjes();
pei.MapMapaEstrategico();
pei.MapCatalogoPei();
pei.MapPeiExcel();
pei.MapSucesion();
var poa = api.MapGroup("").WithMetadata(new RequiereModulo(Poa: true)).AddEndpointFilter<AlcancePoa>();
poa.MapPoas();
poa.MapGet("/mis-actividades", Participacion.Consultar).WithMetadata(new PermiteInvolucrado());
poa.MapPoaEjecucion();
poa.MapPoaCorrecciones();
poa.MapReprogramaciones();
poa.MapContinuidad();
poa.MapPoaIncorporaciones();
poa.MapPoaPendientesCierre();
poa.MapInformePoa();
pei.MapFlujoPei();
pei.MapSeguimientoPei();
pei.MapEvaluacionFinalPei();
pei.MapGet("/peis", async (bool? oficiales, PeiRepository repository, CancellationToken cancellationToken) =>
    Results.Ok(await repository.ListAsync(oficiales is true, cancellationToken)));

pei.MapGet("/peis/{id:guid}", async (Guid id, HttpResponse response, PeiRepository repository, CancellationToken cancellationToken) =>
{
    var snapshot = await repository.FindAsync(id, cancellationToken);
    if (snapshot is null)
        return Results.Problem(statusCode: 404, title: "No se encontró el PEI.");
    response.Headers.ETag = snapshot.ETag;
    return Results.Ok(snapshot.Pei);
});

pei.MapDelete("/peis/{id:guid}", async (Guid id, HttpRequest request, PeiRepository repository, CancellationToken ct) =>
{
    var expected = request.Headers.IfMatch.ToString();
    if (string.IsNullOrWhiteSpace(expected))
        return Results.Problem(statusCode: 428, title: "Envía el ETag vigente del PEI en If-Match.");
    var result = await repository.DeleteDraftAsync(id, expected, ct);
    return result switch
    {
        PeiDeleteStatus.Deleted => Results.NoContent(),
        PeiDeleteStatus.NotFound => Results.Problem(statusCode: 404, title: "No se encontró el PEI."),
        PeiDeleteStatus.Stale => Results.Problem(statusCode: 412, title: "El PEI cambió. Carga su versión actual antes de eliminarlo."),
        PeiDeleteStatus.Conflict => Results.Problem(statusCode: 409, title: "Solo se puede eliminar el borrador inicial vacío y sin dependencias."),
        _ => throw new InvalidOperationException("Resultado de eliminación de PEI inesperado.")
    };
}).RequireAuthorization("EditarPei");

pei.MapPost("/peis", async (HttpRequest request, HttpResponse response, PeiRepository repository, SesionInstitucional source, CancellationToken cancellationToken) =>
{
    var (fields, error) = await ReadFieldsAsync(request, cancellationToken);
    if (error is not null)
        return error;

    if (!await VentanasFormulacion.AutorizadaAsync(source.Conexion, "pei", fields!.FechaInicio.Year, fields.FechaFin.Year, cancellationToken))
        return Results.Problem(statusCode: 409, detail: "No hay una ventana de formulación PEI autorizada que cubra toda la vigencia.");

    var snapshot = await repository.CreateAsync(fields!, cancellationToken);
    response.Headers.ETag = snapshot.ETag;
    return Results.Created($"/api/v1/peis/{snapshot.Pei.Id:D}", snapshot.Pei);
}).RequireAuthorization("EditarPei");

pei.MapPatch("/pei-versiones/{versionId:guid}", async (Guid versionId, HttpRequest request, HttpResponse response,
    PeiRepository repository, SesionInstitucional source, CancellationToken cancellationToken) =>
{
    var expected = request.Headers.IfMatch.ToString();
    if (string.IsNullOrWhiteSpace(expected))
        return Results.Problem(statusCode: 428, title: "Envía el ETag vigente del borrador en If-Match.");

    var current = await repository.FindVersionAsync(versionId, cancellationToken);
    if (current is null)
        return Results.Problem(statusCode: 404, title: "No se encontró la versión del PEI.");
    if (!string.Equals(expected, current.ETag, StringComparison.Ordinal))
        return StaleVersion();

    if (!PeiEstados.Editable(current.Pei.Estado))
        return Results.Problem(statusCode: 409, title: "El PEI no está disponible para edición.");

    var (fields, error) = await ReadFieldsAsync(request, cancellationToken);
    if (error is not null)
        return error;

    if (current.Pei.VersionOrigenId is not null)
    {
        const string fixedPeriod = "Una revisión conserva el tipo y las fechas de vigencia del PEI oficial.";
        var errors = new Dictionary<string, string[]>();
        if (fields!.Tipo != current.Pei.Tipo)
            errors["tipo"] = [fixedPeriod];
        if (fields.FechaInicio != current.Pei.FechaInicio)
            errors["fechaInicio"] = [fixedPeriod];
        if (fields.FechaFin != current.Pei.FechaFin)
            errors["fechaFin"] = [fixedPeriod];
        if (errors.Count > 0)
            return Results.ValidationProblem(errors, statusCode: 422);
    }

    if ((fields!.FechaInicio != current.Pei.FechaInicio || fields.FechaFin != current.Pei.FechaFin) &&
        !await VentanasFormulacion.AutorizadaAsync(source.Conexion, "pei", fields.FechaInicio.Year, fields.FechaFin.Year, cancellationToken))
        return Results.Problem(statusCode: 409, title: "La nueva vigencia no está autorizada por Planificación.");

    PeiSnapshot? saved;
    try
    {
        saved = await repository.UpdateAsync(versionId, current.Revision, fields!, cancellationToken);
    }
    catch (PeriodoConMedicionesException exception)
    {
        var errors = new Dictionary<string, string[]>();
        if (exception.Inicio)
            errors["fechaInicio"] = ["El inicio debe incluir las mediciones ya registradas."];
        if (exception.Fin)
            errors["fechaFin"] = ["El fin debe incluir las mediciones ya registradas."];
        return Results.ValidationProblem(errors, statusCode: 422);
    }
    if (saved is null)
        return StaleVersion();
    response.Headers.ETag = saved.ETag;
    return Results.Ok(saved.Pei);
}).RequireAuthorization("EditarPei");

if (routes)
{
    var endpoints = ((IEndpointRouteBuilder)app).DataSources.SelectMany(source => source.Endpoints).OfType<RouteEndpoint>();
    var operations = from endpoint in endpoints
                     let path = endpoint.RoutePattern.RawText
                     where path is not null && path.StartsWith("/api/v1/", StringComparison.Ordinal)
                     from method in endpoint.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods
                     select new { method, path = path["/api/v1".Length..] };
    Console.WriteLine(JsonSerializer.Serialize(operations));
    return 0;
}
await app.RunAsync();
return 0;

static bool IsLocalHost(string host) =>
    string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
    || (IPAddress.TryParse(host.Trim('[', ']'), out var address) && IPAddress.IsLoopback(address));

static bool IsLocalOrigin(string origin) =>
    string.IsNullOrEmpty(origin)
    || (Uri.TryCreate(origin, UriKind.Absolute, out var uri)
        && uri.Scheme is "http" or "https" && IsLocalHost(uri.Host));

static IResult StaleVersion() =>
    Results.Problem(statusCode: 412, title: "El borrador cambió. Carga la versión actual antes de guardar.");

static async Task<(PeiFields? Fields, IResult? Error)> ReadFieldsAsync(HttpRequest request, CancellationToken cancellationToken)
{
    if (!request.HasJsonContentType())
        return (null, Results.Problem(statusCode: 415, title: "Envía el borrador como JSON."));

    PeiInput? input;
    try
    {
        input = await request.ReadFromJsonAsync<PeiInput>(cancellationToken);
    }
    catch (JsonException)
    {
        return (null, Results.Problem(statusCode: 400, title: "El cuerpo JSON del borrador no es válido."));
    }

    if (input is null)
        return (null, Results.ValidationProblem(new Dictionary<string, string[]> { ["body"] = ["Envía los campos del borrador."] }, statusCode: 422));

    var (fields, errors) = PeiValidation.Validate(input);
    return fields is null
        ? (null, Results.ValidationProblem(errors, statusCode: 422, title: "Revisa los campos del borrador."))
        : (fields, null);
}
