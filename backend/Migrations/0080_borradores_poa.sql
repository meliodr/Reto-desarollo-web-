-- Los vínculos se conservan: las FK impiden borrar elementos con dependencias.
GRANT DELETE ON sisplan.poa_producto, sisplan.poa_actividad TO sisplan_app;
CREATE POLICY eliminar_borrador ON sisplan.poa_producto FOR DELETE TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion','ResponsableArea')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_producto.poa_id AND p.estado IN ('borrador','formulacion','observado'))
    AND NOT EXISTS (SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=poa_producto.id)
);
CREATE POLICY eliminar_borrador ON sisplan.poa_actividad FOR DELETE TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion','ResponsableArea')
    AND EXISTS (SELECT FROM sisplan.poa_producto x JOIN sisplan.poa p ON p.id=x.poa_id
                WHERE x.id=poa_actividad.producto_id AND p.estado IN ('borrador','formulacion','observado'))
    AND NOT EXISTS (SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=poa_actividad.producto_id)
);
CREATE TRIGGER auditar_baja AFTER DELETE ON sisplan.poa_producto FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_baja AFTER DELETE ON sisplan.poa_actividad FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
