CREATE POLICY aplicar_reprogramacion ON sisplan.poa_reprogramacion FOR UPDATE TO sisplan_app
USING (sisplan.rol_modulo('poa')='DirectorPlanificacion' AND estado='aprobada')
WITH CHECK (sisplan.rol_modulo('poa')='DirectorPlanificacion' AND estado='aplicada');
