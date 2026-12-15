using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    // RF-018/022: un borrador puede estar incompleto, pero no pasa a revisión sin su ficha.
    // La misma regla alcanza a las matrices importadas y a los borradores anteriores.
    private static async Task<IResult?> ValidateSubmissionAsync(Plan plan, Guid producto, NpgsqlTransaction tx, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        await using var cmd = new NpgsqlCommand("""
            SELECT p.descripcion, EXISTS (
                SELECT FROM sisplan.responsables_poa(p.dependencia_id) r
                WHERE r.emisor=p.responsable_principal_emisor AND r.sujeto=p.responsable_principal_sujeto), p.dependencia_id
            FROM sisplan.poa_producto p WHERE p.poa_id=@id AND p.id=@producto;
            SELECT a.id, a.nombre, a.medio_verificacion, EXISTS (
                SELECT FROM sisplan.responsables_poa(p.dependencia_id) r
                WHERE r.emisor=a.responsable_emisor AND r.sujeto=a.responsable_sujeto)
            FROM sisplan.poa_actividad a JOIN sisplan.poa_producto p
                ON (p.institucion_id,p.poa_id,p.id)=(a.institucion_id,a.poa_id,a.producto_id)
            WHERE a.poa_id=@id AND a.producto_id=@producto ORDER BY a.id;
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("id", plan.Id);
        cmd.Parameters.AddWithValue("producto", producto);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return Results.NotFound();
        if (reader.IsDBNull(2))
            errors["dependenciaId"] = ["Asigna el área del producto antes de remitir."];
        if (reader.IsDBNull(0) || string.IsNullOrWhiteSpace(reader.GetString(0)))
            errors["descripcion"] = ["Completa la descripción del producto antes de remitir."];
        if (!reader.GetBoolean(1))
            errors["responsablePrincipal"] = ["Asigna un responsable principal activo del área antes de remitir."];

        await reader.NextResultAsync(ct);
        var count = 0;
        while (await reader.ReadAsync(ct))
        {
            count++;
            var prefix = $"actividades.{reader.GetGuid(0)}";
            var name = reader.GetString(1);
            if (reader.IsDBNull(2) || string.IsNullOrWhiteSpace(reader.GetString(2)))
                errors[$"{prefix}.medioVerificacion"] = [$"Indica cómo se verificará la actividad «{name}» antes de remitir."];
            if (!reader.GetBoolean(3))
                errors[$"{prefix}.responsable"] = [$"Asigna un responsable activo del área a la actividad «{name}»."];
        }
        if (count == 0)
            errors["actividades"] = ["Programa al menos una actividad con su meta, unidad, meses y responsable antes de remitir."];
        return errors.Count == 0 ? null : Results.ValidationProblem(errors, statusCode: 422);
    }
}
