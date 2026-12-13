CREATE TABLE sisplan.poa_cierre_anual (
 id uuid PRIMARY KEY, institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(), poa_id uuid NOT NULL UNIQUE,
 resultado jsonb NOT NULL CHECK (jsonb_array_length(resultado->'trimestres')=4), registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(institucion_id,poa_id) REFERENCES sisplan.poa(institucion_id,id)
);
ALTER TABLE sisplan.poa_cierre_anual ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_cierre_anual FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_cierre_anual AS RESTRICTIVE TO sisplan_app USING(institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_cierre_anual.poa_id AND p.institucion_id=poa_cierre_anual.institucion_id));
CREATE POLICY lectura ON sisplan.poa_cierre_anual FOR SELECT TO sisplan_app USING(true);
CREATE POLICY consolidar ON sisplan.poa_cierre_anual FOR INSERT TO sisplan_app WITH CHECK(sisplan.rol_modulo('poa')='DirectorPlanificacion');
GRANT SELECT,INSERT ON sisplan.poa_cierre_anual TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.poa_cierre_anual FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
