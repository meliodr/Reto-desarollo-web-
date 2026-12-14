namespace Sisplan.Api;

internal static class Participacion
{
    internal static async Task<IResult> Consultar(SesionInstitucional sesion, HttpResponse response, CancellationToken ct)
    {
        if (sesion.Activa!.Rol != "Involucrado") return Results.Forbid();
        response.Headers.CacheControl = "private, no-store";
        await using var cmd = sesion.CreateCommand("""
            SELECT coalesce(jsonb_agg(jsonb_build_object(
              'poaId',x.poa_id,'actividadId',x.actividad_id,'producto',x.producto,'nombre',x.actividad,'unidad',x.unidad,
              'meses',x.meses,'anio',p.anio,'responsabilidad',x.responsabilidad,'puedeAvanzar',x.avanzar,'puedeEvidenciar',x.evidenciar,
              'avances',(SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id',e.id,'periodo',e.periodo,'resultado',e.resultado,'valor',e.valor,
                'evidencias',(SELECT coalesce(jsonb_agg(jsonb_build_object('referencia',v.referencia,
                  'estado',coalesce(rev.estado,v.estado),'observacion',coalesce(rev.observacion,v.observacion))
                  ORDER BY v.version),'[]') FROM sisplan.poa_evidencia v
                  LEFT JOIN LATERAL (SELECT estado,observacion FROM sisplan.poa_revision_efectiva r
                    WHERE r.evidencia_id=v.id ORDER BY registrada_en DESC,id DESC LIMIT 1) rev ON true
                  WHERE v.ejecucion_id=e.id AND v.autor_emisor=e.emisor AND v.autor_sujeto=e.sujeto)) ORDER BY e.periodo DESC),'[]')
                FROM sisplan.poa_ejecucion e WHERE e.actividad_id=x.actividad_id AND e.producto_version_id=x.version_id
                  AND e.emisor=current_setting('sisplan.emisor') AND e.sujeto=current_setting('sisplan.sujeto'))
            ) ORDER BY p.anio DESC,x.actividad),'[]')::text
            FROM sisplan.participacion_vigente x JOIN sisplan.poa p ON p.id=x.poa_id
            """);
        return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!, "application/json");
    }
}
