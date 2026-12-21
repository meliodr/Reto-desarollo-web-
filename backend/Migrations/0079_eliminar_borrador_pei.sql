-- RF-028: solo el editor puede borrar el PEI inicial vacío, con ambas revisiones vigentes.
GRANT DELETE ON sisplan.pei, sisplan.pei_version TO sisplan_app;

CREATE POLICY eliminar_borrador ON sisplan.pei FOR DELETE TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND (SELECT sisplan.rol_modulo('pei')) IN ('AnalistaPlanificacion','Planificador')
    AND NOT EXISTS (SELECT FROM sisplan.pei_version v WHERE v.pei_id=pei.id)
);

CREATE POLICY eliminar_borrador ON sisplan.pei_version FOR DELETE TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND (SELECT sisplan.rol_modulo('pei')) IN ('AnalistaPlanificacion','Planificador')
    AND numero=1 AND estado='borrador' AND version_origen_id IS NULL AND revision=1
    AND NOT EXISTS (SELECT FROM sisplan.pei_version posterior WHERE posterior.pei_id=pei_version.pei_id AND posterior.numero>1)
);