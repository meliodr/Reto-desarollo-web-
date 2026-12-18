using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record AreaFormulacion(Guid Id, string Nombre, List<Responsable> Responsables);

    private const string AreasDelExpediente = """
        SELECT dependencia_id FROM sisplan.poa WHERE id=@id AND dependencia_id IS NOT NULL
        UNION
        SELECT dependencia_id FROM sisplan.poa_area_formulacion WHERE poa_id=@id
        """;

    private static async Task<IResult> AddAreaAsync(Guid id, Guid area, HttpRequest request, HttpResponse response,
        SesionInstitucional source, CancellationToken ct)
    {
        if (source.Activa!.LimitadaAlArea) return Results.Forbid();
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, tx, ct);
        if (error is not null) return error;
        if (plan!.Estado is not ("borrador" or "formulacion") || plan.DependenciaId is null)
            return Conflict("Asigna el área inicial del POA y agrega las demás durante la formulación.");

        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT FROM sisplan.dependencia WHERE id=@area AND activa);
            """, source.Conexion, tx);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("area", area);
        if (await command.ExecuteScalarAsync(ct) is not true)
            return FieldError("dependenciaId", "Elige una dependencia activa de esta institución.");
        if (plan.DependenciaId == area) return Conflict("Esta es el área inicial del expediente.");

        command.CommandText = """
            INSERT INTO sisplan.poa_area_formulacion(poa_id,dependencia_id) VALUES (@id,@area)
            ON CONFLICT (institucion_id,poa_id,dependencia_id) DO NOTHING;
            """;
        if (await command.ExecuteNonQueryAsync(ct) == 0) return Conflict("Esta dependencia ya participa en el expediente.");
        command.CommandText = "UPDATE sisplan.poa SET formulacion_multi_area=true, revision=revision+1 WHERE id=@id";
        await command.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        response.Headers.ETag = (plan with { Revision = plan.Revision + 1 }).ETag;
        return Results.Created($"/api/v1/poas/{id}/programacion", new { dependenciaId = area });
    }

    private static async Task<bool> CanUseAreaAsync(Guid id, Guid area, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand($"""
            SELECT EXISTS(SELECT FROM ({AreasDelExpediente}) a JOIN sisplan.dependencia d ON d.id=a.dependencia_id
                WHERE d.id=@area AND d.activa AND (sisplan.dependencia_actual() IS NULL OR d.id=sisplan.dependencia_actual()))
            """, tx.Connection, tx);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("area", area);
        return await command.ExecuteScalarAsync(ct) is true;
    }
}
