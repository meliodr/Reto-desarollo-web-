using System.Text.Json;

namespace Sisplan.Api;

// RF-015: consulta de los cambios estratégicos de un PEI con las diferencias frente a la versión vigente al abrirlos
// y sus efectos en los POA vinculados. El estado es el de la versión propuesta en el flujo de versiones del PEI.
internal static class PeiCambios
{
    internal static async Task<IResult> ListAsync(Guid peiId, SesionInstitucional source, CancellationToken ct)
    {
        await using (var exists = source.CreateCommand("SELECT EXISTS (SELECT FROM sisplan.pei WHERE id = @id)"))
        {
            exists.Parameters.AddWithValue("id", peiId);
            if (await exists.ExecuteScalarAsync(ct) is not true)
                return Results.Problem(statusCode: 404, title: "El PEI no existe o no está disponible.");
        }
        await using var command = source.CreateCommand("""
            SELECT c.id, c.version_vigente, a.numero, c.version_propuesta, n.numero, n.estado, c.ventana,
                   sisplan.ventana_abierta(c.ventana, true), c.justificacion, c.elementos, c.evidencia_tipo,
                   c.evidencia_referencia, c.emisor, c.sujeto, c.creada_en,
                   sisplan.diferencias_pei(c.version_vigente, c.version_propuesta)::text,
                   sisplan.efectos_cambio_pei(c.version_vigente, c.version_propuesta)::text,
                   (SELECT t.motivo FROM sisplan.pei_transicion t WHERE t.pei_version_id = n.id AND t.accion = 'rechazar'
                    ORDER BY t.revision DESC LIMIT 1)
            FROM sisplan.pei_cambio c
            JOIN sisplan.pei_version a ON a.id = c.version_vigente
            JOIN sisplan.pei_version n ON n.id = c.version_propuesta
            WHERE c.pei_id = @id ORDER BY c.creada_en DESC, c.id
            """);
        command.Parameters.AddWithValue("id", peiId);
        var items = new List<object>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            items.Add(new
            {
                id = reader.GetGuid(0),
                versionVigente = new { id = reader.GetGuid(1), numero = reader.GetInt32(2) },
                versionPropuesta = new { id = reader.GetGuid(3), numero = reader.GetInt32(4), estado = reader.GetString(5) },
                ventana = reader.GetFieldValue<DateOnly>(6), ventanaAbierta = reader.GetBoolean(7),
                justificacion = reader.GetString(8), elementos = reader.GetString(9),
                evidencia = new { tipo = reader.GetString(10), referencia = reader.GetString(11) },
                solicitante = new { emisor = reader.GetString(12), sujeto = reader.GetString(13) },
                creadaEn = reader.GetDateTime(14),
                diferencias = JsonDocument.Parse(reader.GetString(15)).RootElement.Clone(),
                efectosPoa = JsonDocument.Parse(reader.GetString(16)).RootElement.Clone(),
                motivoRechazo = reader.IsDBNull(17) ? null : reader.GetString(17),
            });
        return Results.Ok(items);
    }
}
