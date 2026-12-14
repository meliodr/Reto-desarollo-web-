-- RF-020: cambio de participantes de un producto aprobado y conformidad de la unidad de procedencia.
-- Decisiones del equipo (14-dic-2026): el cambio se aplica sobre la versión aprobada vigente, sin
-- crear otra versión; autoriza el Director de Área del producto y, si la persona procede de otra
-- unidad, su Director registra la conformidad en la misma solicitud. El mismo criterio rige la
-- propuesta inicial de RF-019.

-- Las funciones SECURITY DEFINER de abajo escriben tablas con FORCE ROW LEVEL SECURITY y validan
-- por sí mismas rol, institución y área. Solo es seguro si su propietario omite RLS.
DO $$
BEGIN
    IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
        RAISE EXCEPTION 'El propietario de las migraciones debe omitir RLS para las funciones de participación.';
    END IF;
END $$;

-- Unidad de procedencia y conformidad en la propuesta inicial.
ALTER TABLE sisplan.poa_participacion_propuesta
    ADD COLUMN dependencia_origen uuid,
    ADD COLUMN conformidad text CHECK (conformidad IN ('conforme','denegada')),
    ADD COLUMN conformidad_por text,
    ADD COLUMN conformidad_en timestamptz,
    ADD COLUMN conformidad_motivo text CHECK (conformidad_motivo IS NULL OR char_length(btrim(conformidad_motivo)) BETWEEN 1 AND 1000),
    ADD FOREIGN KEY (institucion_id, dependencia_origen) REFERENCES sisplan.dependencia(institucion_id, id),
    ADD CHECK ((conformidad IS NULL) = (conformidad_por IS NULL AND conformidad_en IS NULL));

CREATE TABLE sisplan.poa_participacion_cambio (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    version_id uuid NOT NULL REFERENCES sisplan.poa_producto_version(id),
    tipo text NOT NULL CHECK (tipo IN ('agregar','sustituir','retirar')),
    entrante_emisor text,
    entrante_sujeto text,
    saliente_emisor text,
    saliente_sujeto text,
    dependencia_origen uuid,
    responsabilidad text CHECK (responsabilidad IS NULL OR char_length(btrim(responsabilidad)) BETWEEN 1 AND 500),
    avanzar boolean NOT NULL DEFAULT false,
    evidenciar boolean NOT NULL DEFAULT false,
    actividades uuid[] NOT NULL CHECK (cardinality(actividades) BETWEEN 1 AND 200),
    justificacion text NOT NULL CHECK (char_length(btrim(justificacion)) BETWEEN 1 AND 1000),
    contexto jsonb NOT NULL,
    estado text NOT NULL DEFAULT 'presentada' CHECK (estado IN ('presentada','aplicada','rechazada','retirada')),
    solicitante text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    presentada_en timestamptz NOT NULL DEFAULT now(),
    conformidad text CHECK (conformidad IN ('conforme','denegada')),
    conformidad_por text,
    conformidad_en timestamptz,
    conformidad_motivo text CHECK (conformidad_motivo IS NULL OR char_length(btrim(conformidad_motivo)) BETWEEN 1 AND 1000),
    decidida_por text,
    decidida_en timestamptz,
    motivo text CHECK (motivo IS NULL OR char_length(btrim(motivo)) BETWEEN 1 AND 1000),
    FOREIGN KEY (entrante_emisor, entrante_sujeto, institucion_id) REFERENCES sisplan.membresia(emisor, sujeto, institucion_id),
    FOREIGN KEY (institucion_id, dependencia_origen) REFERENCES sisplan.dependencia(institucion_id, id),
    CHECK ((tipo = 'retirar') = (entrante_sujeto IS NULL)),
    CHECK ((tipo = 'agregar') = (saliente_sujeto IS NULL)),
    CHECK ((entrante_sujeto IS NULL) = (entrante_emisor IS NULL) AND (saliente_sujeto IS NULL) = (saliente_emisor IS NULL)),
    CHECK ((entrante_sujeto IS NULL) = (dependencia_origen IS NULL AND responsabilidad IS NULL)),
    CHECK ((conformidad IS NULL) = (conformidad_por IS NULL AND conformidad_en IS NULL)),
    CHECK ((estado = 'presentada') = (decidida_por IS NULL AND decidida_en IS NULL))
);

ALTER TABLE sisplan.poa_participacion_cambio ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_participacion_cambio FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.poa_participacion_cambio FOR SELECT TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_participacion_cambio.poa_id
        AND p.institucion_id = poa_participacion_cambio.institucion_id));
CREATE POLICY alta ON sisplan.poa_participacion_cambio FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = (SELECT sisplan.institucion_actual()) AND estado = 'presentada' AND conformidad IS NULL
    AND solicitante = current_setting('sisplan.sujeto')
    AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_participacion_cambio.poa_id
        AND p.institucion_id = poa_participacion_cambio.institucion_id));
CREATE POLICY retiro ON sisplan.poa_participacion_cambio FOR UPDATE TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual()) AND solicitante = current_setting('sisplan.sujeto')
    AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion')
) WITH CHECK (institucion_id = (SELECT sisplan.institucion_actual()) AND estado = 'retirada');
GRANT SELECT, INSERT, UPDATE ON sisplan.poa_participacion_cambio TO sisplan_app;
CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.poa_participacion_cambio
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- Los roles que ya ven el POA consultan también sus participaciones vigentes y retiradas.
CREATE POLICY lectura_poa ON sisplan.poa_participacion FOR SELECT TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion',
        'DirectorArea','MaximaAutoridad','Auditor')
    AND EXISTS (SELECT FROM sisplan.poa_actividad a WHERE a.id = poa_participacion.actividad_id));

-- Unidades activas para declarar la procedencia; los nombres de dependencia no son reservados.
CREATE FUNCTION sisplan.unidades_activas()
RETURNS TABLE(id uuid, nombre text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT d.id, d.nombre FROM sisplan.dependencia d
    WHERE d.institucion_id = sisplan.institucion_actual() AND d.activa AND sisplan.rol_modulo('poa') IS NOT NULL
    ORDER BY d.nombre, d.id
$$;
REVOKE ALL ON FUNCTION sisplan.unidades_activas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.unidades_activas() TO sisplan_app;

-- Bandeja del Director de otra unidad: no ve el POA, solo lo necesario para dar o negar su conformidad.
CREATE FUNCTION sisplan.conformidades_participacion()
RETURNS TABLE(objeto text, id uuid, fecha timestamptz, anio integer, area text, producto text, actividades text,
              tipo text, persona text, saliente text, responsabilidad text, justificacion text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT 'propuesta', pr.id, pr.propuesta_en, p.anio, d.nombre, x.nombre, a.nombre, 'agregar', pr.sujeto, NULL::text,
           pr.responsabilidad, NULL::text
    FROM sisplan.poa_participacion_propuesta pr
    JOIN sisplan.poa p ON p.id = pr.poa_id AND p.institucion_id = pr.institucion_id
    JOIN sisplan.dependencia d ON d.id = p.dependencia_id AND d.institucion_id = p.institucion_id
    JOIN sisplan.poa_actividad a ON a.id = pr.actividad_id
    JOIN sisplan.poa_producto x ON x.id = a.producto_id
    WHERE pr.institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('poa') = 'DirectorArea'
      AND pr.dependencia_origen = sisplan.dependencia_actual() AND pr.dependencia_origen <> p.dependencia_id
      AND pr.estado = 'propuesta' AND pr.conformidad IS NULL
    UNION ALL
    SELECT 'cambio', c.id, c.presentada_en, p.anio, d.nombre, c.contexto->>'producto',
           (SELECT string_agg(n, ' · ') FROM jsonb_array_elements_text(c.contexto->'actividades') n),
           c.tipo, c.entrante_sujeto, c.saliente_sujeto, c.responsabilidad, c.justificacion
    FROM sisplan.poa_participacion_cambio c
    JOIN sisplan.poa p ON p.id = c.poa_id AND p.institucion_id = c.institucion_id
    JOIN sisplan.dependencia d ON d.id = p.dependencia_id AND d.institucion_id = p.institucion_id
    WHERE c.institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('poa') = 'DirectorArea'
      AND c.dependencia_origen = sisplan.dependencia_actual() AND c.dependencia_origen <> p.dependencia_id
      AND c.estado = 'presentada' AND c.conformidad IS NULL
    ORDER BY 3, 2
$$;
REVOKE ALL ON FUNCTION sisplan.conformidades_participacion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.conformidades_participacion() TO sisplan_app;

-- Devuelve 'ok' o el motivo del rechazo; no revela expedientes ajenos (responde 'no_encontrada').
CREATE FUNCTION sisplan.decidir_conformidad_participacion(objeto text, expediente uuid, conforme boolean, nota text)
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
        FROM sisplan.poa p
        WHERE pr.id = expediente AND pr.institucion_id = sisplan.institucion_actual() AND p.id = pr.poa_id
          AND p.institucion_id = pr.institucion_id AND pr.dependencia_origen = sisplan.dependencia_actual()
          AND pr.dependencia_origen <> p.dependencia_id AND pr.estado = 'propuesta' AND pr.conformidad IS NULL;
    ELSIF objeto = 'cambio' THEN
        UPDATE sisplan.poa_participacion_cambio c SET conformidad = CASE WHEN conforme THEN 'conforme' ELSE 'denegada' END,
            conformidad_por = actor, conformidad_en = now(), conformidad_motivo = nullif(btrim(nota), '')
        FROM sisplan.poa p
        WHERE c.id = expediente AND c.institucion_id = sisplan.institucion_actual() AND p.id = c.poa_id
          AND p.institucion_id = c.institucion_id AND c.dependencia_origen = sisplan.dependencia_actual()
          AND c.dependencia_origen <> p.dependencia_id AND c.estado = 'presentada' AND c.conformidad IS NULL;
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
CREATE FUNCTION sisplan.decidir_cambio_participacion(expediente uuid, aplicar boolean, nota text)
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
    SELECT p.dependencia_id INTO area FROM sisplan.poa p WHERE p.id = c.poa_id AND p.institucion_id = c.institucion_id;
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
    IF EXISTS (SELECT FROM sisplan.poa_producto_version n WHERE n.producto_id = c.producto_id AND n.poa_id = c.poa_id
        AND n.numero > (SELECT numero FROM sisplan.poa_producto_version WHERE id = c.version_id)) THEN
        RETURN 'base_obsoleta';
    END IF;
    IF c.entrante_sujeto IS NOT NULL AND NOT EXISTS (SELECT FROM sisplan.membresia m WHERE m.emisor = c.entrante_emisor
        AND m.sujeto = c.entrante_sujeto AND m.institucion_id = c.institucion_id AND m.rol = 'Involucrado' AND m.activa) THEN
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
