using Npgsql;

namespace Sisplan.Api;

// RF-010/RF-050: cada consulta de un expediente POA comprueba su ámbito por separado. Si el POA no es visible
// para la membresía activa, sus subrecursos (ejecución, saldo, cierre, reprogramaciones, continuidad,
// correcciones, archivos) responden igual que la programación: 404, sin revelar que el expediente existe.
internal sealed class AlcancePoa : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        if (!HttpMethods.IsGet(http.Request.Method)
            || (http.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText?.StartsWith("/api/v1/poas/{id:guid}/", StringComparison.Ordinal) is not true
            || !Guid.TryParse(http.Request.RouteValues["id"]?.ToString(), out var id))
            return await next(context);
        var sesion = http.RequestServices.GetRequiredService<SesionInstitucional>();
        await using var command = sesion.CreateCommand("SELECT EXISTS (SELECT FROM sisplan.poa WHERE id=@id)");
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteScalarAsync(http.RequestAborted) is true
            ? await next(context)
            : Results.Problem(statusCode: 404, title: "El POA no está disponible en este ámbito.");
    }
}
