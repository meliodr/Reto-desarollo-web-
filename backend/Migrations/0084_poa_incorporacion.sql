-- RF-029/RF-031/RF-042/RF-043/RF-044: expediente aditivo; nunca actualiza versiones oficiales anteriores.
CREATE TABLE sisplan.poa_incorporacion (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    justificacion text NOT NULL CHECK (char_length(btrim(justificacion)) BETWEEN 1 AND 1000),
    estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','presentada','observada','correccion_remitida','correccion_autorizada','remitida','elevada','aprobada','rechazada','publicada')),
    presentada_en timestamptz,
    version_producto uuid REFERENCES sisplan.poa_producto_version(id),
    version_poa uuid REFERENCES sisplan.poa_version_oficial(id),
    correcciones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(correcciones)='array'),
    decisiones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(decisiones)='array'),
    FOREIGN KEY (institucion_id,poa_id,producto_id) REFERENCES sisplan.poa_producto(institucion_id,poa_id,id),
    CHECK ((estado='publicada')=(version_producto IS NOT NULL AND version_poa IS NOT NULL))
);
CREATE UNIQUE INDEX poa_incorporacion_activa ON sisplan.poa_incorporacion(institucion_id,producto_id)
 WHERE estado IN ('borrador','presentada','observada','correccion_remitida','correccion_autorizada','remitida','elevada','aprobada');
CREATE INDEX poa_incorporacion_poa ON sisplan.poa_incorporacion(poa_id,presentada_en);
ALTER TABLE sisplan.poa_incorporacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_incorporacion FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_incorporacion AS RESTRICTIVE TO sisplan_app
 USING(institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_id AND p.institucion_id=poa_incorporacion.institucion_id));
CREATE POLICY lectura ON sisplan.poa_incorporacion FOR SELECT TO sisplan_app
 USING(sisplan.rol_modulo('poa')<>'Involucrado');
CREATE POLICY alta ON sisplan.poa_incorporacion FOR INSERT TO sisplan_app
 WITH CHECK(estado='borrador' AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
  AND sisplan.rol_modulo('poa') IN ('ResponsableArea','AnalistaPlanificacion','Planificador','DirectorPlanificacion'));
CREATE POLICY tramite ON sisplan.poa_incorporacion FOR UPDATE TO sisplan_app USING(true) WITH CHECK(
 CASE estado
  WHEN 'borrador' THEN emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
  WHEN 'presentada' THEN emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
  WHEN 'observada' THEN sisplan.rol_modulo('poa')='DirectorArea'
  WHEN 'correccion_remitida' THEN sisplan.rol_modulo('poa')='DirectorArea'
  WHEN 'correccion_autorizada' THEN sisplan.rol_modulo('poa')='DirectorPlanificacion'
  WHEN 'remitida' THEN sisplan.rol_modulo('poa')='DirectorArea'
  WHEN 'elevada' THEN sisplan.rol_modulo('poa')='DirectorPlanificacion'
  WHEN 'aprobada' THEN sisplan.rol_modulo('poa')='MaximaAutoridad'
  WHEN 'publicada' THEN sisplan.rol_modulo('poa')='DirectorPlanificacion'
  WHEN 'rechazada' THEN sisplan.rol_modulo('poa') IN ('DirectorArea','DirectorPlanificacion','MaximaAutoridad')
  ELSE false END);
GRANT SELECT,INSERT,UPDATE ON sisplan.poa_incorporacion TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON sisplan.poa_incorporacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
