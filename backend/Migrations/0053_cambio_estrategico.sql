-- RF-015: cambio estratégico justificado sobre el flujo de versiones del PEI. Decisión del equipo (14-dic-2026):
-- Planificación abre la solicitud con una versión borrador nueva; solo pasa a la Máxima Autoridad dentro de la
-- ventana de solicitudes; la Máxima Autoridad aprueba o rechaza; Planificación la aplica (publica) aunque la ventana
-- haya cerrado y, hasta entonces, rige la versión oficial anterior.

-- Una versión rechazada queda como historia y deja de ser la versión en curso del PEI.
ALTER TABLE sisplan.pei_version DROP CONSTRAINT pei_version_estado_check;
ALTER TABLE sisplan.pei_version ADD CONSTRAINT pei_version_estado_check
    CHECK (estado IN ('borrador', 'en_revision', 'observado', 'corregido', 'aprobado', 'publicado', 'rechazado'));
ALTER TABLE sisplan.pei_transicion DROP CONSTRAINT pei_transicion_accion_check;
ALTER TABLE sisplan.pei_transicion ADD CONSTRAINT pei_transicion_accion_check
    CHECK (accion IN ('enviar', 'revisar', 'validar_comite', 'aprobar', 'devolver', 'corregir', 'publicar', 'rechazar'));
-- Solo la Máxima Autoridad rechaza en firme; el resto de la política de 0008 se conserva.
DROP POLICY alta ON sisplan.pei_transicion;
CREATE POLICY alta ON sisplan.pei_transicion FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual()
    AND emisor=current_setting('sisplan.emisor',true) AND sujeto=current_setting('sisplan.sujeto',true)
    AND CASE (SELECT sisplan.rol_modulo('pei'))
        WHEN 'AnalistaPlanificacion' THEN accion IN ('enviar','corregir')
        WHEN 'Planificador' THEN accion IN ('enviar','corregir')
        WHEN 'DirectorPlanificacion' THEN accion IN ('revisar','devolver','publicar')
        WHEN 'ComiteEstrategico' THEN accion IN ('validar_comite','devolver')
        WHEN 'MaximaAutoridad' THEN accion IN ('aprobar','devolver','rechazar')
        ELSE false END
);

-- Tras un rechazo, la versión oficial puede recibir otra solicitud de cambio: solo un sucesor activo por origen.
DROP INDEX sisplan.pei_version_un_sucesor_por_origen;
CREATE UNIQUE INDEX pei_version_un_sucesor_por_origen ON sisplan.pei_version (version_origen_id)
WHERE version_origen_id IS NOT NULL AND estado <> 'rechazado';

CREATE TABLE sisplan.pei_cambio (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    pei_id uuid NOT NULL,
    version_vigente uuid NOT NULL,
    version_propuesta uuid NOT NULL UNIQUE,
    ventana date NOT NULL CHECK (extract(day FROM ventana) = 1 AND extract(month FROM ventana) IN (1, 4, 7, 10)),
    justificacion text NOT NULL CHECK (char_length(btrim(justificacion)) BETWEEN 1 AND 4000),
    elementos text NOT NULL CHECK (char_length(btrim(elementos)) BETWEEN 1 AND 4000),
    evidencia_tipo text NOT NULL CHECK (evidencia_tipo IN ('pdf', 'excel', 'imagen', 'acta', 'contrato', 'url')),
    evidencia_referencia text NOT NULL CHECK (char_length(btrim(evidencia_referencia)) BETWEEN 1 AND 2048),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (institucion_id, pei_id) REFERENCES sisplan.pei(institucion_id, id),
    FOREIGN KEY (institucion_id, version_vigente) REFERENCES sisplan.pei_version(institucion_id, id),
    FOREIGN KEY (institucion_id, version_propuesta) REFERENCES sisplan.pei_version(institucion_id, id)
);
CREATE INDEX pei_cambio_por_pei ON sisplan.pei_cambio(pei_id, creada_en DESC);

ALTER TABLE sisplan.pei_cambio ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.pei_cambio FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.pei_cambio FOR SELECT TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('pei') IS NOT NULL);
CREATE POLICY alta ON sisplan.pei_cambio FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = sisplan.institucion_actual()
    AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion', 'Planificador')
    AND emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto'));
GRANT SELECT, INSERT ON sisplan.pei_cambio TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.pei_cambio FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- Diferencias entre la versión vigente y la propuesta. La revisión copia los ejes en orden, los objetivos por
-- código dentro del eje y los indicadores por nombre dentro del objetivo; con esas llaves se emparejan.
CREATE FUNCTION sisplan.diferencias_pei(anterior uuid, nueva uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    WITH ejes AS (
        SELECT v.version, e.id, row_number() OVER (PARTITION BY v.version ORDER BY e.creado_en, e.id) orden, n.nombre, n.activo
        FROM (VALUES ('anterior', anterior), ('nueva', nueva)) v(version, id)
        JOIN sisplan.eje e ON e.pei_version_id = v.id
        CROSS JOIN LATERAL (SELECT nombre, activo FROM sisplan.eje_version WHERE eje_id = e.id ORDER BY revision DESC LIMIT 1) n
    ), pares AS (
        SELECT coalesce(a.orden, b.orden) orden, a.id a_id, b.id b_id, a.nombre a_nombre, b.nombre b_nombre, a.activo a_activo, b.activo b_activo
        FROM (SELECT * FROM ejes WHERE version = 'anterior') a FULL JOIN (SELECT * FROM ejes WHERE version = 'nueva') b ON a.orden = b.orden
    ), objs AS (
        SELECT e.version, e.orden, o.id, o.codigo, o.nombre, o.activo,
               concat_ws('|', o.descripcion, o.resultado_esperado, o.linea_accion) texto
        FROM ejes e JOIN sisplan.objetivo o ON o.eje_id = e.id
    ), objetivos AS (
        SELECT coalesce(a.codigo, b.codigo) codigo, a.id a_id, b.id b_id, a.nombre a_nombre, b.nombre b_nombre,
               a.activo a_activo, b.activo b_activo, a.texto a_texto, b.texto b_texto
        FROM (SELECT * FROM objs WHERE version = 'anterior') a
        FULL JOIN (SELECT * FROM objs WHERE version = 'nueva') b ON a.orden = b.orden AND a.codigo = b.codigo
    ), inds AS (
        SELECT o.version, o.orden, o.codigo, i.id, i.nombre, i.meta,
               concat_ws('|', i.formula, i.unidad, i.linea_base, i.frecuencia, i.sentido, i.metodo_calculo) def
        FROM objs o JOIN sisplan.indicador i ON i.objetivo_id = o.id
    ), indicadores AS (
        SELECT coalesce(a.codigo, b.codigo) codigo, coalesce(a.nombre, b.nombre) nombre, a.id a_id, b.id b_id,
               a.meta a_meta, b.meta b_meta, a.def a_def, b.def b_def
        FROM (SELECT * FROM inds WHERE version = 'anterior') a
        FULL JOIN (SELECT * FROM inds WHERE version = 'nueva') b ON a.orden = b.orden AND a.codigo = b.codigo AND a.nombre = b.nombre
    ), cambios AS (
        SELECT 'eje' elemento, orden::text clave, coalesce(b_nombre, a_nombre) nombre, CASE
                 WHEN a_id IS NULL THEN 'agregado' WHEN b_id IS NULL THEN 'retirado'
                 WHEN a_activo AND NOT b_activo THEN 'desactivado' WHEN NOT a_activo AND b_activo THEN 'activado'
                 WHEN a_nombre <> b_nombre THEN 'renombrado' END cambio,
               CASE WHEN a_nombre <> b_nombre THEN jsonb_build_object('antes', a_nombre, 'despues', b_nombre) END detalle
        FROM pares
        UNION ALL
        SELECT 'objetivo', codigo, coalesce(b_nombre, a_nombre), CASE
                 WHEN a_id IS NULL THEN 'agregado' WHEN b_id IS NULL THEN 'retirado'
                 WHEN a_activo AND NOT b_activo THEN 'desactivado' WHEN NOT a_activo AND b_activo THEN 'activado'
                 WHEN a_nombre <> b_nombre OR a_texto <> b_texto THEN 'modificado' END,
               CASE WHEN a_nombre <> b_nombre THEN jsonb_build_object('antes', a_nombre, 'despues', b_nombre) END
        FROM objetivos
        UNION ALL
        SELECT 'indicador', codigo || ' · ' || nombre, nombre, CASE
                 WHEN a_id IS NULL THEN 'agregado' WHEN b_id IS NULL THEN 'retirado'
                 WHEN a_meta IS DISTINCT FROM b_meta OR a_def <> b_def THEN 'modificado' END,
               CASE WHEN a_meta IS DISTINCT FROM b_meta THEN jsonb_build_object('antes', a_meta, 'despues', b_meta) END
        FROM indicadores
    )
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('elemento', elemento, 'clave', clave, 'nombre', nombre,
               'cambio', cambio, 'detalle', detalle)) ORDER BY elemento, clave), '[]'::jsonb)
    FROM cambios WHERE cambio IS NOT NULL;
$$;

-- Efectos en los POA vinculados a la versión vigente: productos alineados a ejes u objetivos que la propuesta
-- retira o desactiva (RF-034). Se informan; los POA conservan su versión hasta que Planificación los revise.
CREATE FUNCTION sisplan.efectos_cambio_pei(anterior uuid, nueva uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    WITH ejes AS (
        SELECT v.version, e.id, row_number() OVER (PARTITION BY v.version ORDER BY e.creado_en, e.id) orden,
               (SELECT activo FROM sisplan.eje_version WHERE eje_id = e.id ORDER BY revision DESC LIMIT 1) activo
        FROM (VALUES ('anterior', anterior), ('nueva', nueva)) v(version, id) JOIN sisplan.eje e ON e.pei_version_id = v.id
    ), ejes_afectados AS (
        SELECT a.id FROM ejes a LEFT JOIN ejes b ON b.version = 'nueva' AND b.orden = a.orden
        WHERE a.version = 'anterior' AND (b.id IS NULL OR (a.activo AND NOT b.activo))
    ), objetivos_afectados AS (
        SELECT a.id FROM ejes ea JOIN sisplan.objetivo a ON a.eje_id = ea.id
        LEFT JOIN ejes eb ON eb.version = 'nueva' AND eb.orden = ea.orden
        LEFT JOIN sisplan.objetivo b ON b.eje_id = eb.id AND b.codigo = a.codigo
        WHERE ea.version = 'anterior' AND (b.id IS NULL OR (a.activo AND NOT b.activo))
    ), vinculos AS (
        SELECT DISTINCT ON (al.producto_id) al.poa_id, al.producto_id, al.eje_id, al.objetivo_id
        FROM sisplan.poa_alineacion al
        WHERE al.pei_version_id = anterior AND (al.tipo = 'vinculo' OR al.resolucion = 'corregido')
        ORDER BY al.producto_id, al.registrada_en DESC, al.id DESC
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('poaId', p.id, 'anio', p.anio, 'estado', p.estado,
               'productosAfectados', (SELECT count(*) FROM vinculos v WHERE v.poa_id = p.id
                   AND (v.eje_id IN (SELECT id FROM ejes_afectados) OR v.objetivo_id IN (SELECT id FROM objetivos_afectados))))
           ORDER BY p.anio, p.id), '[]'::jsonb)
    FROM sisplan.poa p WHERE p.pei_version_id = anterior;
$$;
GRANT EXECUTE ON FUNCTION sisplan.diferencias_pei(uuid, uuid), sisplan.efectos_cambio_pei(uuid, uuid) TO sisplan_app;
