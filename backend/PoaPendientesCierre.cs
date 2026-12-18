using Npgsql;

namespace Sisplan.Api;

internal static class PoaPendientesCierre
{
    public static void MapPoaPendientesCierre(this RouteGroupBuilder api) => api
        .MapGet("/poas/pendientes-de-cierre", ListAsync).RequireAuthorization("CerrarPoa");

    private static async Task<IResult> ListAsync(SesionInstitucional s, CancellationToken ct)
    {
        // El expediente nace del resultado congelado, no del estado actual de la evidencia.
        const string sql = """
            SELECT c.poa_id,c.id,c.periodo,p.anio,e.id,e.periodo,e.resultado,v.id,v.tipo,v.referencia,
                   v.registrada_en,c.registrado_en,pv.contenido->>'nombre',actividad.valor->>'nombre',
                   coalesce(revision.observacion,v.observacion),v.version,coalesce(revision.estado,v.estado),v.autor_sujeto
            FROM sisplan.cierre_por_ambito c JOIN sisplan.poa p ON p.id=c.poa_id
            CROSS JOIN LATERAL jsonb_array_elements(c.resultado->'actividades') a
            CROSS JOIN LATERAL jsonb_array_elements(a->'detallePendiente') d
            JOIN sisplan.poa_producto_version pv ON pv.id=(a->>'productoVersionId')::uuid AND pv.poa_id=p.id
            CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') actividad(valor)
            JOIN sisplan.poa_ejecucion e ON e.id=(d->>'ejecucionId')::uuid AND e.poa_id=p.id
            JOIN sisplan.poa_evidencia v ON v.ejecucion_id=e.id AND d->'evidencias' ? v.id::text
            LEFT JOIN LATERAL (
                SELECT r.observacion,r.estado FROM sisplan.poa_revision_efectiva r
                WHERE r.evidencia_id=v.id AND r.registrada_en<=c.registrado_en
                ORDER BY r.registrada_en DESC,r.id DESC LIMIT 1
            ) revision ON true
            WHERE actividad.valor->>'id'=e.actividad_id::text AND NOT EXISTS (
                SELECT FROM sisplan.poa_regularizacion r WHERE r.cierre_id=c.id AND r.evidencia_id=v.id
            )
            ORDER BY c.periodo,v.registrada_en,v.id
            """;
        await using var tx = await s.Conexion.BeginTransactionAsync(ct);
        await using var options = new NpgsqlCommand("SET LOCAL jit=off", s.Conexion, tx);
        await options.ExecuteNonQueryAsync(ct);
        await using var cmd = new NpgsqlCommand(sql, s.Conexion, tx);
        await using var rows = await cmd.ExecuteReaderAsync(ct);
        var pendientes = new List<object>();
        while (await rows.ReadAsync(ct)) pendientes.Add(new {
            poaId=rows.GetGuid(0), cierreId=rows.GetGuid(1), trimestreOrigen=rows.GetFieldValue<DateOnly>(2),
            anio=rows.GetInt32(3), ejecucionId=rows.GetGuid(4), periodoOrigen=rows.GetFieldValue<DateOnly>(5),
            declaracion=rows.GetString(6), evidenciaId=rows.GetGuid(7), tipo=rows.GetString(8), referencia=rows.GetString(9),
            presentadaEn=rows.GetDateTime(10), cerradaEn=rows.GetDateTime(11), producto=rows.GetString(12), actividad=rows.GetString(13),
            observacion=rows.IsDBNull(14)?null:rows.GetString(14), version=rows.GetInt32(15), responsableRevision="Director de Planificación",
            estadoAlCierre=rows.GetString(16), aportanteAlCierre=rows.GetString(16)=="observada"?rows.GetString(17):null
        });
        return Results.Ok(pendientes);
    }
}
