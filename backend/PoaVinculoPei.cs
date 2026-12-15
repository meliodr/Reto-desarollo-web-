using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record ReferenciaPei(Guid PeiVersionId);

    private static async Task<IResult> VincularPei(Guid id, ReferenciaPei input, HttpRequest request,
        HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        if (!source.Activa!.Modulos.Pei) return Results.Forbid();
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (plan,error) = await LockedPlanAsync(id,request,source.Conexion,tx,ct);
        if (error is not null) return error;
        if (plan!.MultiArea && source.Activa.LimitadaAlArea) return Results.Forbid();
        if (!Editable(plan!.Estado)) return Conflict("Solo se puede vincular un POA en formulación.");
        await using var cmd = new NpgsqlCommand("""
            UPDATE sisplan.poa p SET pei_id=v.pei_id, pei_version_id=v.id, revision=p.revision+1
            FROM sisplan.pei_version v WHERE p.id=@id AND p.pei_id IS NULL AND v.id=@version
              AND v.institucion_id=p.institucion_id AND v.estado='publicado'
              AND p.fecha_inicio>=v.fecha_inicio AND p.fecha_fin<=v.fecha_fin
              AND NOT EXISTS (SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.numero>v.numero AND n.estado='publicado')
            """,source.Conexion,tx);
        cmd.Parameters.AddWithValue("id",id); cmd.Parameters.AddWithValue("version",input.PeiVersionId);
        try {
            if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Conflict("Selecciona la versión oficial vigente que cubra este POA independiente.");
        } catch (PostgresException e) when (e.SqlState==PostgresErrorCodes.UniqueViolation) {
            return Conflict("Ya existe un expediente vinculado para este año.");
        }
        await tx.CommitAsync(ct);
        response.Headers.ETag=(plan with { Revision=plan.Revision+1 }).ETag;
        return Results.Ok(new {poaId=id,input.PeiVersionId});
    }
}
