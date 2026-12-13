CREATE TABLE sisplan.poa_importacion (
    id uuid PRIMARY KEY, institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(), poa_id uuid NOT NULL,
    huella text NOT NULL, revision_excel jsonb NOT NULL, creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'), sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    UNIQUE (poa_id,huella), FOREIGN KEY(institucion_id,poa_id) REFERENCES sisplan.poa(institucion_id,id)
);
ALTER TABLE sisplan.poa_importacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_importacion FORCE ROW LEVEL SECURITY;
CREATE POLICY consultar ON sisplan.poa_importacion FOR SELECT TO sisplan_app USING (EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_importacion.poa_id AND p.institucion_id=poa_importacion.institucion_id) AND institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorPlanificacion','AnalistaPlanificacion','Planificador'));
CREATE POLICY preparar ON sisplan.poa_importacion FOR INSERT TO sisplan_app WITH CHECK (institucion_id=sisplan.institucion_actual() AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto') AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorPlanificacion','AnalistaPlanificacion','Planificador') AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_importacion.poa_id AND p.institucion_id=poa_importacion.institucion_id AND p.estado IN ('borrador','formulacion','observado')));
GRANT SELECT,INSERT ON sisplan.poa_importacion TO sisplan_app;
ALTER TABLE sisplan.poa_importacion ADD COLUMN confirmacion jsonb, ADD COLUMN confirmada_en timestamptz;
GRANT UPDATE(confirmacion,confirmada_en) ON sisplan.poa_importacion TO sisplan_app;
CREATE POLICY confirmar ON sisplan.poa_importacion FOR UPDATE TO sisplan_app USING (confirmada_en IS NULL AND institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorPlanificacion','AnalistaPlanificacion','Planificador') AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_importacion.poa_id AND p.estado IN ('formulacion','borrador','observado'))) WITH CHECK (confirmada_en IS NOT NULL AND confirmacion IS NOT NULL AND institucion_id=sisplan.institucion_actual());
CREATE TRIGGER auditar_importacion AFTER INSERT OR UPDATE ON sisplan.poa_importacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
