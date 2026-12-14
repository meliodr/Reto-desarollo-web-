-- RF-033: descarte de un producto cuya discontinuación ya decidió la institución.
-- Decisión del equipo (14-dic-2026): el responsable lo solicita en una ventana trimestral con la evidencia de la
-- decisión; el Director de Planificación comprueba el respaldo y lo aplica o rechaza, sin Área ni Máxima Autoridad.
-- La exclusión genera una versión oficial nueva del POA sin el producto y conserva toda su historia.

ALTER TABLE sisplan.poa_producto_flujo DROP CONSTRAINT poa_producto_flujo_estado_check;
ALTER TABLE sisplan.poa_producto_flujo ADD CONSTRAINT poa_producto_flujo_estado_check
    CHECK (estado IN ('borrador','en_revision_area','en_revision_tecnica','observado','rechazado','aprobado_tecnico','descartado'));

CREATE TABLE sisplan.poa_descarte (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    version_base uuid NOT NULL REFERENCES sisplan.poa_producto_version(id),
    ventana date NOT NULL CHECK (ventana = date_trunc('quarter', ventana)::date),
    motivo text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 1 AND 1000),
    evidencia_tipo text NOT NULL CHECK (evidencia_tipo IN ('pdf','excel','imagen','acta','contrato','url')),
    evidencia_referencia text NOT NULL CHECK (char_length(btrim(evidencia_referencia)) BETWEEN 1 AND 2048),
    -- Actividades ejecutadas y pendientes y metas afectadas, calculadas al presentar sobre la versión base.
    resumen jsonb NOT NULL CHECK (jsonb_typeof(resumen) = 'object'),
    estado text NOT NULL DEFAULT 'presentada' CHECK (estado IN ('presentada','aplicada','rechazada','retirada')),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    presentada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    decisiones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(decisiones) = 'array'),
    version_poa uuid REFERENCES sisplan.poa_version_oficial(id),
    CHECK ((estado = 'aplicada') = (version_poa IS NOT NULL)),
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id)
);
CREATE UNIQUE INDEX poa_descarte_activo ON sisplan.poa_descarte(institucion_id, producto_id) WHERE estado = 'presentada';
CREATE INDEX poa_descarte_por_poa ON sisplan.poa_descarte(poa_id, presentada_en);

-- El adjunto va aparte para no copiar hasta 5 MiB en cada evento de auditoría del expediente.
CREATE TABLE sisplan.poa_descarte_archivo (
    descarte_id uuid PRIMARY KEY REFERENCES sisplan.poa_descarte(id),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    contenido bytea NOT NULL CHECK (octet_length(contenido) BETWEEN 1 AND 5242880)
);

ALTER TABLE sisplan.poa_descarte ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_descarte FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_descarte AS RESTRICTIVE TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual() AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_id));
CREATE POLICY lectura ON sisplan.poa_descarte FOR SELECT TO sisplan_app USING (sisplan.rol_modulo('poa') <> 'Involucrado');
CREATE POLICY alta ON sisplan.poa_descarte FOR INSERT TO sisplan_app WITH CHECK (
    estado = 'presentada' AND version_poa IS NULL
    AND sisplan.rol_modulo('poa') IN ('ResponsableArea', 'AnalistaPlanificacion', 'Planificador', 'DirectorPlanificacion')
    AND emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto'));
CREATE POLICY tramite ON sisplan.poa_descarte FOR UPDATE TO sisplan_app
    USING (estado = 'presentada')
    WITH CHECK (CASE estado
        WHEN 'retirada' THEN emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto')
        WHEN 'aplicada' THEN sisplan.rol_modulo('poa') = 'DirectorPlanificacion'
        WHEN 'rechazada' THEN sisplan.rol_modulo('poa') = 'DirectorPlanificacion'
        ELSE false END);
GRANT SELECT, INSERT, UPDATE ON sisplan.poa_descarte TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON sisplan.poa_descarte
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

ALTER TABLE sisplan.poa_descarte_archivo ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_descarte_archivo FORCE ROW LEVEL SECURITY;
CREATE POLICY leer ON sisplan.poa_descarte_archivo FOR SELECT TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual() AND EXISTS (SELECT FROM sisplan.poa_descarte d WHERE d.id = descarte_id));
CREATE POLICY adjuntar ON sisplan.poa_descarte_archivo FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = sisplan.institucion_actual() AND EXISTS (SELECT FROM sisplan.poa_descarte d WHERE d.id = descarte_id
        AND d.estado = 'presentada' AND d.emisor = current_setting('sisplan.emisor') AND d.sujeto = current_setting('sisplan.sujeto')));
GRANT SELECT, INSERT ON sisplan.poa_descarte_archivo TO sisplan_app;
