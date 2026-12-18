-- RF-010/050. La inscripción en un POA común no amplía el ámbito de ejecución.
-- Las políticas de evidencias, archivos y revisiones ya exigen un avance visible.
CREATE POLICY actividad_visible ON sisplan.poa_ejecucion AS RESTRICTIVE TO sisplan_app
USING (sisplan.dependencia_actual() IS NULL OR EXISTS (
    SELECT FROM sisplan.poa_actividad a
    WHERE (a.institucion_id,a.poa_id,a.id) =
          (poa_ejecucion.institucion_id,poa_ejecucion.poa_id,poa_ejecucion.actividad_id)));
CREATE POLICY actividad_visible ON sisplan.poa_reprogramacion AS RESTRICTIVE TO sisplan_app
USING (sisplan.dependencia_actual() IS NULL OR EXISTS (
    SELECT FROM sisplan.poa_actividad a
    WHERE (a.institucion_id,a.poa_id,a.id) =
          (poa_reprogramacion.institucion_id,poa_reprogramacion.poa_id,poa_reprogramacion.actividad_id)));
CREATE POLICY evidencia_visible ON sisplan.poa_regularizacion AS RESTRICTIVE TO sisplan_app
USING (sisplan.dependencia_actual() IS NULL OR EXISTS (
    SELECT FROM sisplan.poa_evidencia v WHERE v.id=poa_regularizacion.evidencia_id));
CREATE POLICY producto_visible ON sisplan.poa_continuidad AS RESTRICTIVE TO sisplan_app
USING (sisplan.dependencia_actual() IS NULL OR EXISTS (
    SELECT FROM sisplan.poa_producto p
    WHERE (p.institucion_id,p.poa_id,p.id) =
          (poa_continuidad.institucion_id,poa_continuidad.poa_id,poa_continuidad.producto_id)));

-- Las instantáneas se conservan intactas. Las lecturas de área se proyectan
-- sobre actividades visibles hoy, también para cierres antiguos sin areaId.
CREATE FUNCTION sisplan.cierre_visible(datos jsonb, plan uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
    SELECT CASE WHEN sisplan.dependencia_actual() IS NULL THEN datos ELSE
        jsonb_set(datos,'{actividades}',coalesce((
            SELECT jsonb_agg(fila ORDER BY orden)
            FROM jsonb_array_elements(datos->'actividades') WITH ORDINALITY items(fila,orden)
            JOIN sisplan.poa_actividad a ON a.id=(fila->>'actividadId')::uuid AND a.poa_id=plan
        ),'[]'::jsonb))
    END
$$;

CREATE FUNCTION sisplan.anual_visible(datos jsonb, plan uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
    SELECT CASE WHEN sisplan.dependencia_actual() IS NULL THEN datos ELSE
        jsonb_build_object(
            'anio',datos->'anio',
            'trimestres',coalesce((
                SELECT jsonb_agg(jsonb_set(t,'{resultado}',sisplan.cierre_visible(t->'resultado',plan)) ORDER BY n)
                FROM jsonb_array_elements(datos->'trimestres') WITH ORDINALITY x(t,n)
            ),'[]'::jsonb),
            'actividadesAnuales',coalesce((
                SELECT jsonb_agg(f ORDER BY n)
                FROM jsonb_array_elements(nullif(datos->'actividadesAnuales','null'::jsonb)) WITH ORDINALITY x(f,n)
                JOIN sisplan.poa_actividad a ON a.id=(f->>'actividadId')::uuid AND a.poa_id=plan
            ),'[]'::jsonb),
            'reprogramacionesAlConsolidar',coalesce((
                SELECT jsonb_agg(f ORDER BY n)
                FROM jsonb_array_elements(datos->'reprogramacionesAlConsolidar') WITH ORDINALITY x(f,n)
                JOIN sisplan.poa_actividad a ON a.id=(f->>'actividadId')::uuid AND a.poa_id=plan
            ),'[]'::jsonb),
            'regularizacionesAlConsolidar',coalesce((
                SELECT jsonb_agg(f ORDER BY n)
                FROM jsonb_array_elements(datos->'regularizacionesAlConsolidar') WITH ORDINALITY x(f,n)
                JOIN sisplan.poa_regularizacion r ON r.id=(f->>'id')::uuid
                JOIN sisplan.poa_cierre c ON c.id=r.cierre_id AND c.poa_id=plan
            ),'[]'::jsonb)
        )
    END
$$;
