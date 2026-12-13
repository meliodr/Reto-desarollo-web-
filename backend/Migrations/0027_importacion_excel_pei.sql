CREATE TABLE sisplan.pei_importacion (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    pei_id uuid NOT NULL,
    huella text NOT NULL,
    revision_excel jsonb NOT NULL,
    confirmacion jsonb,
    confirmada_en timestamptz,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    UNIQUE (pei_id, huella),
    FOREIGN KEY (institucion_id, pei_id) REFERENCES sisplan.pei(institucion_id, id)
);
ALTER TABLE sisplan.pei_importacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.pei_importacion FORCE ROW LEVEL SECURITY;
CREATE POLICY consultar ON sisplan.pei_importacion FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador')
);
CREATE POLICY preparar ON sisplan.pei_importacion FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual() AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador')
    AND EXISTS(SELECT FROM sisplan.pei p JOIN sisplan.pei_version v ON v.pei_id=p.id WHERE p.id=pei_importacion.pei_id AND p.institucion_id=pei_importacion.institucion_id AND v.estado IN ('borrador','observado') AND NOT EXISTS(SELECT FROM sisplan.pei_version newer WHERE newer.pei_id=v.pei_id AND newer.numero>v.numero))
);
GRANT SELECT,INSERT ON sisplan.pei_importacion TO sisplan_app;
GRANT UPDATE(confirmacion,confirmada_en) ON sisplan.pei_importacion TO sisplan_app;
CREATE POLICY confirmar ON sisplan.pei_importacion FOR UPDATE TO sisplan_app USING (
    confirmada_en IS NULL AND institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador')
) WITH CHECK (confirmada_en IS NOT NULL AND confirmacion IS NOT NULL AND institucion_id=sisplan.institucion_actual());
CREATE TRIGGER auditar_importacion_pei AFTER INSERT OR UPDATE ON sisplan.pei_importacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
