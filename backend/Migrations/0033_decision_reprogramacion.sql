ALTER TABLE sisplan.poa_reprogramacion ADD COLUMN decisiones jsonb NOT NULL DEFAULT '[]';
GRANT UPDATE(estado,decisiones) ON sisplan.poa_reprogramacion TO sisplan_app;
CREATE POLICY decidir ON sisplan.poa_reprogramacion FOR UPDATE TO sisplan_app
USING (CASE sisplan.rol_modulo('poa')
 WHEN 'MaximaAutoridad' THEN estado='remitida'
 WHEN 'ResponsableArea' THEN estado IN ('solicitada','remitida') AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
 ELSE sisplan.rol_modulo('poa') IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador') AND estado='solicitada' END)
WITH CHECK (CASE sisplan.rol_modulo('poa') WHEN 'MaximaAutoridad' THEN estado IN ('aprobada','rechazada') WHEN 'ResponsableArea' THEN estado='retirada' ELSE sisplan.rol_modulo('poa') IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador') AND estado='remitida' END);
