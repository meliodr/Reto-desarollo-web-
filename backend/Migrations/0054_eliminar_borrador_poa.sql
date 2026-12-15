GRANT DELETE ON sisplan.poa TO sisplan_app;

CREATE POLICY eliminar_borrador ON sisplan.poa FOR DELETE TO sisplan_app
USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND ((SELECT sisplan.dependencia_actual()) IS NULL OR dependencia_id = (SELECT sisplan.dependencia_actual()))
    AND (SELECT sisplan.rol_modulo('poa')) IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador','ResponsableArea')
    AND estado IN ('borrador', 'formulacion')
);
