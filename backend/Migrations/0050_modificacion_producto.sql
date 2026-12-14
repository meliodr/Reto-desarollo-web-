-- RF-029/RF-030/RF-031/RF-032: modificación ordinaria de un producto aprobado.
-- Decisiones del equipo (14-dic-2026): la revisa el Director de Área y la aprueba y aplica el Director de
-- Planificación, sin la Máxima Autoridad. Solo cambia actividades en períodos futuros: nombre, unidad,
-- meta, responsable, fechas y distribución mensual; se pueden agregar actividades y excluir las que no
-- tienen ejecución. Los meses de trimestres cerrados y la ejecución reconocida no cambian.

DO $$
BEGIN
    IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
        RAISE EXCEPTION 'El propietario de las migraciones debe omitir RLS para trasladar participaciones.';
    END IF;
END $$;

CREATE TABLE sisplan.poa_modificacion (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    version_base uuid NOT NULL REFERENCES sisplan.poa_producto_version(id),
    ventana date NOT NULL CHECK (ventana = date_trunc('quarter', ventana)::date),
    actividades jsonb NOT NULL CHECK (jsonb_typeof(actividades) = 'array' AND jsonb_array_length(actividades) BETWEEN 1 AND 200),
    justificacion text NOT NULL CHECK (char_length(btrim(justificacion)) BETWEEN 1 AND 1000),
    estado text NOT NULL DEFAULT 'presentada'
        CHECK (estado IN ('presentada', 'observada', 'remitida', 'aplicada', 'rechazada', 'retirada')),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    presentada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    decisiones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(decisiones) = 'array'),
    version_producto uuid REFERENCES sisplan.poa_producto_version(id),
    version_poa uuid REFERENCES sisplan.poa_version_oficial(id),
    CHECK ((estado = 'aplicada') = (version_producto IS NOT NULL AND version_poa IS NOT NULL)),
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id)
);
-- RF-032: una sola solicitud activa de modificación de planificación por producto.
CREATE UNIQUE INDEX poa_modificacion_activa ON sisplan.poa_modificacion(institucion_id, producto_id)
    WHERE estado IN ('presentada', 'observada', 'remitida');
CREATE INDEX poa_modificacion_por_poa ON sisplan.poa_modificacion(poa_id, presentada_en);

ALTER TABLE sisplan.poa_modificacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_modificacion FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_modificacion AS RESTRICTIVE TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual() AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_id));
CREATE POLICY lectura ON sisplan.poa_modificacion FOR SELECT TO sisplan_app USING (sisplan.rol_modulo('poa') <> 'Involucrado');
CREATE POLICY alta ON sisplan.poa_modificacion FOR INSERT TO sisplan_app WITH CHECK (
    estado = 'presentada' AND version_producto IS NULL
    AND sisplan.rol_modulo('poa') IN ('ResponsableArea', 'AnalistaPlanificacion', 'Planificador', 'DirectorPlanificacion')
    AND emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto'));
-- Cada estado de llegada exige su función; las propias del solicitante exigen su autoría.
CREATE POLICY tramite ON sisplan.poa_modificacion FOR UPDATE TO sisplan_app
    USING (estado IN ('presentada', 'observada', 'remitida'))
    WITH CHECK (CASE estado
        WHEN 'presentada' THEN emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto')
        WHEN 'retirada' THEN emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto')
        WHEN 'remitida' THEN sisplan.rol_modulo('poa') = 'DirectorArea'
        WHEN 'observada' THEN sisplan.rol_modulo('poa') IN ('DirectorArea', 'DirectorPlanificacion')
        WHEN 'rechazada' THEN sisplan.rol_modulo('poa') IN ('DirectorArea', 'DirectorPlanificacion')
        WHEN 'aplicada' THEN sisplan.rol_modulo('poa') = 'DirectorPlanificacion'
        ELSE false END);
GRANT SELECT, INSERT, UPDATE ON sisplan.poa_modificacion TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON sisplan.poa_modificacion
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- RF-019/RF-020 con RF-031: al generar una versión nueva del producto, las participaciones activas de la
-- anterior siguen vigentes en las actividades que conserva. Sin esto el Involucrado perdería el acceso
-- tras una reprogramación o modificación, aunque nadie lo haya retirado.
CREATE FUNCTION sisplan.trasladar_participaciones(anterior uuid, nueva uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    trasladadas integer;
BEGIN
    IF sisplan.rol_modulo('poa') IS DISTINCT FROM 'DirectorPlanificacion' THEN
        RAISE EXCEPTION 'Solo Planificación aplica versiones nuevas.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
        SELECT FROM sisplan.poa_producto_version a JOIN sisplan.poa_producto_version n
            ON n.producto_id = a.producto_id AND n.poa_id = a.poa_id AND n.institucion_id = a.institucion_id
        WHERE a.id = anterior AND n.id = nueva AND n.numero > a.numero AND a.institucion_id = sisplan.institucion_actual()) THEN
        RAISE EXCEPTION 'Las versiones no corresponden al mismo producto.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO sisplan.poa_participacion(institucion_id, actividad_id, version_id, emisor, sujeto, avanzar, evidenciar, responsabilidad)
    SELECT x.institucion_id, x.actividad_id, nueva, x.emisor, x.sujeto, x.avanzar, x.evidenciar, x.responsabilidad
    FROM sisplan.poa_participacion x JOIN sisplan.poa_producto_version n ON n.id = nueva
    WHERE x.version_id = anterior AND x.activa
      AND EXISTS (SELECT FROM jsonb_array_elements(n.contenido->'actividades') a WHERE a->>'id' = x.actividad_id::text)
    ON CONFLICT (institucion_id, emisor, sujeto, actividad_id, version_id) DO NOTHING;
    GET DIAGNOSTICS trasladadas = ROW_COUNT;
    RETURN trasladadas;
END $$;
REVOKE ALL ON FUNCTION sisplan.trasladar_participaciones(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.trasladar_participaciones(uuid, uuid) TO sisplan_app;
