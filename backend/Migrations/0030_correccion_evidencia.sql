-- Cada decisión enlaza a la original. No se actualizan la evidencia ni el cierre.
CREATE TABLE sisplan.poa_correccion_evidencia (
 id uuid PRIMARY KEY,
 institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 evidencia_id uuid NOT NULL,
 expediente uuid NOT NULL,
 paso integer NOT NULL CHECK (paso BETWEEN 1 AND 5),
 accion text NOT NULL,
 detalle text NOT NULL CHECK(length(btrim(detalle)) BETWEEN 1 AND 2048),
 emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
 sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
 fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(expediente,paso),
 UNIQUE(institucion_id,evidencia_id,id),
 FOREIGN KEY(institucion_id,evidencia_id) REFERENCES sisplan.poa_evidencia(institucion_id,id),
 FOREIGN KEY(institucion_id,evidencia_id,expediente) REFERENCES sisplan.poa_correccion_evidencia(institucion_id,evidencia_id,id),
 CHECK((paso=1 AND id=expediente AND accion='solicitar') OR (paso=2 AND accion IN ('remitir','denegar')) OR (paso=3 AND accion IN ('autorizar','denegar')) OR (paso=4 AND accion='corregir') OR (paso=5 AND accion IN ('validar','observar')))
);
ALTER TABLE sisplan.poa_correccion_evidencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_correccion_evidencia FORCE ROW LEVEL SECURITY;
CREATE POLICY leer ON sisplan.poa_correccion_evidencia FOR SELECT TO sisplan_app USING (institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.poa_evidencia v WHERE v.id=evidencia_id AND CASE sisplan.rol_modulo('poa') WHEN 'ResponsableArea' THEN v.autor_emisor=current_setting('sisplan.emisor') AND v.autor_sujeto=current_setting('sisplan.sujeto') ELSE sisplan.rol_modulo('poa') IN ('DirectorArea','DirectorPlanificacion','Planificador','AnalistaPlanificacion','Auditor','MaximaAutoridad') END));
CREATE POLICY registrar ON sisplan.poa_correccion_evidencia FOR INSERT TO sisplan_app WITH CHECK (institucion_id=sisplan.institucion_actual() AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto') AND EXISTS(SELECT FROM sisplan.poa_evidencia v WHERE v.id=evidencia_id AND (paso NOT IN (1,4) OR (v.autor_emisor=emisor AND v.autor_sujeto=sujeto))) AND CASE paso WHEN 2 THEN sisplan.rol_modulo('poa')='DirectorArea' WHEN 3 THEN sisplan.rol_modulo('poa') IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador') WHEN 5 THEN sisplan.rol_modulo('poa') IN ('DirectorArea','DirectorPlanificacion') ELSE sisplan.rol_modulo('poa')='ResponsableArea' END);
GRANT SELECT,INSERT ON sisplan.poa_correccion_evidencia TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.poa_correccion_evidencia FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- El historial ordinario y el de correcciones comparten el mismo estado de revisión.
CREATE VIEW sisplan.poa_revision_efectiva WITH (security_invoker=true) AS
 SELECT id,evidencia_id,estado,observacion,emisor,sujeto,registrada_en FROM sisplan.poa_evidencia_revision
 UNION ALL
 SELECT id,evidencia_id,CASE accion WHEN 'corregir' THEN 'correccion_pendiente' WHEN 'validar' THEN 'validada' ELSE 'observada' END,detalle,emisor,sujeto,fecha
 FROM sisplan.poa_correccion_evidencia WHERE accion IN ('corregir','validar','observar');
GRANT SELECT ON sisplan.poa_revision_efectiva TO sisplan_app;
CREATE VIEW sisplan.poa_correccion_abierta WITH (security_invoker=true) AS
 SELECT h.expediente,h.evidencia_id FROM sisplan.poa_correccion_evidencia h WHERE h.paso=1 AND NOT EXISTS(
 SELECT FROM sisplan.poa_correccion_evidencia fin WHERE fin.expediente=h.expediente AND (fin.paso=5 OR fin.accion='denegar'));
GRANT SELECT ON sisplan.poa_correccion_abierta TO sisplan_app;
