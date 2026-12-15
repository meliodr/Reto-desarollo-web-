-- RF-017: evaluación final inmutable, separada de la planificación oficial y del seguimiento.
ALTER TABLE sisplan.pei_version ADD UNIQUE (institucion_id, pei_id, id);

CREATE TABLE sisplan.pei_evaluacion_final (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    pei_id uuid NOT NULL UNIQUE,
    version_id uuid NOT NULL,
    datos jsonb NOT NULL CHECK (jsonb_typeof(datos) = 'object'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    FOREIGN KEY (institucion_id, pei_id, version_id) REFERENCES sisplan.pei_version(institucion_id, pei_id, id)
);
ALTER TABLE sisplan.pei_evaluacion_final ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.pei_evaluacion_final FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.pei_evaluacion_final AS RESTRICTIVE TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual() AND EXISTS (
        SELECT FROM sisplan.pei_version v WHERE v.id=pei_evaluacion_final.version_id));
CREATE POLICY lectura ON sisplan.pei_evaluacion_final FOR SELECT TO sisplan_app
    USING (sisplan.rol_modulo('pei') IS NOT NULL);
CREATE POLICY registrar ON sisplan.pei_evaluacion_final FOR INSERT TO sisplan_app
    WITH CHECK (sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion')
        AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
        AND EXISTS (SELECT FROM sisplan.pei_version v WHERE v.id=pei_evaluacion_final.version_id AND v.pei_id=pei_evaluacion_final.pei_id
            AND v.estado='publicado' AND v.fecha_fin<CURRENT_DATE
            AND NOT EXISTS (SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.estado='publicado' AND n.numero>v.numero)));
GRANT SELECT, INSERT ON sisplan.pei_evaluacion_final TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.pei_evaluacion_final FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
