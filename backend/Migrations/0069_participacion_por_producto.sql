-- RF-019/020. La unidad de destino es la del producto, incluso al ampliar un expediente.
CREATE OR REPLACE FUNCTION sisplan.conformidades_participacion()
RETURNS TABLE(objeto text, id uuid, fecha timestamptz, anio integer, area text, producto text, actividades text,
              tipo text, persona text, saliente text, responsabilidad text, justificacion text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT 'propuesta', pr.id, pr.propuesta_en, p.anio, d.nombre, x.nombre, a.nombre, 'agregar', pr.sujeto, NULL::text,
           pr.responsabilidad, NULL::text
    FROM sisplan.poa_participacion_propuesta pr
    JOIN sisplan.poa p ON p.id = pr.poa_id AND p.institucion_id = pr.institucion_id
    JOIN sisplan.poa_actividad a ON a.id = pr.actividad_id
    JOIN sisplan.poa_producto x ON x.id = a.producto_id AND x.poa_id = p.id AND x.institucion_id = p.institucion_id
    JOIN sisplan.dependencia d ON d.id = x.dependencia_id AND d.institucion_id = p.institucion_id
    WHERE pr.institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('poa') = 'DirectorArea'
      AND pr.dependencia_origen = sisplan.dependencia_actual() AND pr.dependencia_origen <> x.dependencia_id
      AND pr.estado = 'propuesta' AND pr.conformidad IS NULL
    UNION ALL
    SELECT 'cambio', c.id, c.presentada_en, p.anio, d.nombre, c.contexto->>'producto',
           (SELECT string_agg(n, ' · ') FROM jsonb_array_elements_text(c.contexto->'actividades') n),
           c.tipo, c.entrante_sujeto, c.saliente_sujeto, c.responsabilidad, c.justificacion
    FROM sisplan.poa_participacion_cambio c
    JOIN sisplan.poa p ON p.id = c.poa_id AND p.institucion_id = c.institucion_id
    JOIN sisplan.poa_producto x ON x.id = c.producto_id AND x.poa_id = p.id AND x.institucion_id = p.institucion_id
    JOIN sisplan.dependencia d ON d.id = x.dependencia_id AND d.institucion_id = p.institucion_id
    WHERE c.institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('poa') = 'DirectorArea'
      AND c.dependencia_origen = sisplan.dependencia_actual() AND c.dependencia_origen <> x.dependencia_id
      AND c.estado = 'presentada' AND c.conformidad IS NULL
    ORDER BY 3, 2
$$;
REVOKE ALL ON FUNCTION sisplan.conformidades_participacion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.conformidades_participacion() TO sisplan_app;

-- Devuelve 'ok' o el motivo del rechazo; no revela expedientes ajenos (responde 'no_encontrada').
CREATE OR REPLACE FUNCTION sisplan.decidir_conformidad_participacion(objeto text, expediente uuid, conforme boolean, nota text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    filas integer;
    actor text := current_setting('sisplan.sujeto');
BEGIN
    IF sisplan.rol_modulo('poa') IS DISTINCT FROM 'DirectorArea' OR sisplan.dependencia_actual() IS NULL THEN
        RETURN 'no_encontrada';
    END IF;
    IF NOT conforme AND (nota IS NULL OR char_length(btrim(nota)) NOT BETWEEN 1 AND 1000) THEN
        RETURN 'motivo';
    END IF;
    IF objeto = 'propuesta' THEN
        UPDATE sisplan.poa_participacion_propuesta pr SET conformidad = CASE WHEN conforme THEN 'conforme' ELSE 'denegada' END,
            conformidad_por = actor, conformidad_en = now(), conformidad_motivo = nullif(btrim(nota), ''), revision = pr.revision + 1
        FROM sisplan.poa_actividad a JOIN sisplan.poa_producto x ON x.id = a.producto_id AND x.poa_id = a.poa_id
        WHERE a.id = pr.actividad_id AND pr.id = expediente AND pr.institucion_id = sisplan.institucion_actual() AND x.poa_id = pr.poa_id
          AND x.institucion_id = pr.institucion_id AND pr.dependencia_origen = sisplan.dependencia_actual()
          AND pr.dependencia_origen <> x.dependencia_id AND pr.estado = 'propuesta' AND pr.conformidad IS NULL;
    ELSIF objeto = 'cambio' THEN
        UPDATE sisplan.poa_participacion_cambio c SET conformidad = CASE WHEN conforme THEN 'conforme' ELSE 'denegada' END,
            conformidad_por = actor, conformidad_en = now(), conformidad_motivo = nullif(btrim(nota), '')
        FROM sisplan.poa_producto x
        WHERE x.id = c.producto_id AND c.id = expediente AND c.institucion_id = sisplan.institucion_actual() AND x.poa_id = c.poa_id
          AND x.institucion_id = c.institucion_id AND c.dependencia_origen = sisplan.dependencia_actual()
          AND c.dependencia_origen <> x.dependencia_id AND c.estado = 'presentada' AND c.conformidad IS NULL;
    ELSE
        RETURN 'no_encontrada';
    END IF;
    GET DIAGNOSTICS filas = ROW_COUNT;
    RETURN CASE WHEN filas = 1 THEN 'ok' ELSE 'no_encontrada' END;
END $$;
REVOKE ALL ON FUNCTION sisplan.decidir_conformidad_participacion(text, uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.decidir_conformidad_participacion(text, uuid, boolean, text) TO sisplan_app;

-- El Director de Área del producto autoriza y aplica, o rechaza. Aplicar sobre una versión que ya
-- no es la vigente se rechaza para que el solicitante revise su propuesta.
CREATE OR REPLACE FUNCTION sisplan.decidir_cambio_participacion(expediente uuid, aplicar boolean, nota text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    c sisplan.poa_participacion_cambio;
    area uuid;
    actividad uuid;
    actor text := current_setting('sisplan.sujeto');
BEGIN
    SELECT * INTO c FROM sisplan.poa_participacion_cambio WHERE id = expediente
        AND institucion_id = sisplan.institucion_actual() FOR UPDATE;
    IF NOT FOUND THEN RETURN 'no_encontrada'; END IF;
    SELECT x.dependencia_id INTO area FROM sisplan.poa_producto x
      WHERE x.id = c.producto_id AND x.poa_id = c.poa_id AND x.institucion_id = c.institucion_id FOR UPDATE;
    IF area IS NULL THEN RETURN 'no_encontrada'; END IF;
    IF sisplan.rol_modulo('poa') IS DISTINCT FROM 'DirectorArea' OR area IS DISTINCT FROM sisplan.dependencia_actual() THEN
        RETURN 'no_encontrada';
    END IF;
    IF c.estado <> 'presentada' THEN RETURN 'resuelta'; END IF;
    IF NOT aplicar THEN
        IF nota IS NULL OR char_length(btrim(nota)) NOT BETWEEN 1 AND 1000 THEN RETURN 'motivo'; END IF;
        UPDATE sisplan.poa_participacion_cambio SET estado = 'rechazada', decidida_por = actor, decidida_en = now(),
            motivo = btrim(nota) WHERE id = c.id;
        RETURN 'ok';
    END IF;
    IF c.dependencia_origen IS NOT NULL AND c.dependencia_origen <> area AND c.conformidad IS DISTINCT FROM 'conforme' THEN
        RETURN 'conformidad';
    END IF;
    IF NOT EXISTS (SELECT FROM sisplan.poa_producto_flujo f
        WHERE f.producto_id = c.producto_id AND f.poa_id = c.poa_id AND f.estado = 'aprobado_tecnico')
       OR EXISTS (SELECT FROM sisplan.poa_producto_version n WHERE n.producto_id = c.producto_id AND n.poa_id = c.poa_id
        AND n.numero > (SELECT numero FROM sisplan.poa_producto_version WHERE id = c.version_id)) THEN
        RETURN 'base_obsoleta';
    END IF;
    IF c.entrante_sujeto IS NOT NULL AND NOT EXISTS (SELECT FROM sisplan.involucrados_poa() i
        JOIN sisplan.empleados_poa() e USING (emisor,sujeto)
        WHERE i.emisor = c.entrante_emisor AND i.sujeto = c.entrante_sujeto
          AND (e.dependencia_id IS NULL OR e.dependencia_id = c.dependencia_origen)
          AND EXISTS (SELECT FROM sisplan.unidades_activas() u WHERE u.id = c.dependencia_origen)) THEN
        RETURN 'sin_acceso';
    END IF;
    FOREACH actividad IN ARRAY c.actividades LOOP
        IF c.saliente_sujeto IS NOT NULL THEN
            UPDATE sisplan.poa_participacion SET activa = false WHERE actividad_id = actividad AND version_id = c.version_id
                AND emisor = c.saliente_emisor AND sujeto = c.saliente_sujeto AND institucion_id = c.institucion_id AND activa;
            IF NOT FOUND THEN RAISE EXCEPTION 'cambio_desfasado' USING ERRCODE = 'P0002'; END IF;
        END IF;
        IF c.entrante_sujeto IS NOT NULL THEN
            INSERT INTO sisplan.poa_participacion(institucion_id, actividad_id, version_id, emisor, sujeto, avanzar, evidenciar, responsabilidad)
            VALUES (c.institucion_id, actividad, c.version_id, c.entrante_emisor, c.entrante_sujeto, c.avanzar, c.evidenciar, c.responsabilidad)
            ON CONFLICT (institucion_id, emisor, sujeto, actividad_id, version_id) DO UPDATE
                SET activa = true, avanzar = excluded.avanzar, evidenciar = excluded.evidenciar, responsabilidad = excluded.responsabilidad
                WHERE NOT poa_participacion.activa;
            IF NOT FOUND THEN RAISE EXCEPTION 'cambio_desfasado' USING ERRCODE = 'P0002'; END IF;
        END IF;
    END LOOP;
    UPDATE sisplan.poa_participacion_cambio SET estado = 'aplicada', decidida_por = actor, decidida_en = now(),
        motivo = nullif(btrim(nota), '') WHERE id = c.id;
    RETURN 'ok';
EXCEPTION WHEN SQLSTATE 'P0002' THEN
    RETURN 'desfasada';
END $$;
REVOKE ALL ON FUNCTION sisplan.decidir_cambio_participacion(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.decidir_cambio_participacion(uuid, boolean, text) TO sisplan_app;
