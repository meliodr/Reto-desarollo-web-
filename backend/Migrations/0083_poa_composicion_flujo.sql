-- La responsabilidad de preparar y remitir una composición pertenece al Responsable del área.
DROP POLICY composition_write ON sisplan.poa_composicion_area;
CREATE POLICY composition_submit ON sisplan.poa_composicion_area FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa')='ResponsableArea'
    AND estado='pendiente'
    AND dependencia_id=sisplan.dependencia_actual()
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_composicion_area.poa_id
        AND p.institucion_id=poa_composicion_area.institucion_id
        AND (p.dependencia_id=poa_composicion_area.dependencia_id OR EXISTS (
            SELECT FROM sisplan.poa_area_formulacion a WHERE a.poa_id=p.id
                AND a.institucion_id=p.institucion_id AND a.dependencia_id=poa_composicion_area.dependencia_id))));
CREATE POLICY composition_apply ON sisplan.poa_composicion_area FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa')='DirectorPlanificacion' AND estado='publicada');
CREATE POLICY composition_decide_area ON sisplan.poa_composicion_area FOR UPDATE TO sisplan_app
USING (institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa')='DirectorArea'
    AND dependencia_id=sisplan.dependencia_actual() AND estado='pendiente')
WITH CHECK (institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa')='DirectorArea'
    AND dependencia_id=sisplan.dependencia_actual() AND estado IN ('aprobada','observada','rechazada'));
CREATE POLICY composition_publish ON sisplan.poa_composicion_area FOR UPDATE TO sisplan_app
USING (institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='DirectorPlanificacion' AND estado='aprobada')
WITH CHECK (institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='DirectorPlanificacion' AND estado='publicada');
REVOKE UPDATE ON sisplan.poa_composicion_area FROM sisplan_app;
GRANT UPDATE (estado,decision,revision) ON sisplan.poa_composicion_area TO sisplan_app;

DROP POLICY composition_products_write ON sisplan.poa_composicion_producto;
CREATE POLICY composition_products_write ON sisplan.poa_composicion_producto FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorPlanificacion')
    AND EXISTS (SELECT FROM sisplan.poa_composicion_area c
        JOIN sisplan.poa_producto p ON p.institucion_id=c.institucion_id AND p.poa_id=c.poa_id AND p.id=poa_composicion_producto.producto_id
        WHERE c.id=poa_composicion_producto.composicion_id
          AND c.institucion_id=poa_composicion_producto.institucion_id
          AND (sisplan.rol_modulo('poa')='DirectorPlanificacion'
               OR c.dependencia_id=sisplan.dependencia_actual()
                  AND p.dependencia_id=c.dependencia_id)));

-- La cabecera admite la revisión de un área aunque el POA aún no sea multiárea.
DROP POLICY trabajo_area_inscrita ON sisplan.poa;
CREATE POLICY trabajo_area_inscrita ON sisplan.poa FOR UPDATE TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorArea')
    AND (dependencia_id=sisplan.dependencia_actual() OR EXISTS (SELECT FROM sisplan.poa_area_formulacion a
        WHERE a.poa_id=poa.id AND a.institucion_id=poa.institucion_id
          AND a.dependencia_id=sisplan.dependencia_actual())));

-- Las decisiones por área no mueven el estado anual; la Autoridad solo decide el POA consolidado.
DROP POLICY autorizar_composicion_area ON sisplan.poa_transicion;
DROP POLICY aprobacion_area_independiente ON sisplan.poa_transicion;
DROP POLICY alta ON sisplan.poa_transicion;
CREATE POLICY alta ON sisplan.poa_transicion FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual()
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND CASE sisplan.rol_modulo('poa')
      WHEN 'ResponsableArea' THEN accion='enviar' AND estado_anterior=estado_nuevo AND EXISTS (
        SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id
          AND c.institucion_id=poa_transicion.institucion_id AND c.dependencia_id=sisplan.dependencia_actual()
          AND c.emisor=poa_transicion.emisor AND c.sujeto=poa_transicion.sujeto AND c.estado='pendiente')
      WHEN 'DirectorArea' THEN accion IN ('aprobar_area','devolver','rechazar')
        AND estado_anterior=estado_nuevo AND EXISTS (
        SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id
          AND c.institucion_id=poa_transicion.institucion_id AND c.dependencia_id=sisplan.dependencia_actual()
          AND c.estado=CASE accion WHEN 'aprobar_area' THEN 'aprobada' WHEN 'devolver' THEN 'observada' ELSE 'rechazada' END)
      WHEN 'DirectorPlanificacion' THEN
        (accion='consolidar' AND estado_anterior IN ('borrador','formulacion','observado','aprobado_area') AND estado_nuevo='consolidado'
          AND EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id AND c.institucion_id=poa_transicion.institucion_id AND c.estado='aprobada')
          AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id AND c.institucion_id=poa_transicion.institucion_id AND c.estado='pendiente'))
        OR (accion='publicar' AND estado_anterior='aprobado' AND estado_nuevo='publicado')
      WHEN 'MaximaAutoridad' THEN
        (accion='aprobar' AND estado_anterior='consolidado' AND estado_nuevo='aprobado'
          AND EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id AND c.institucion_id=poa_transicion.institucion_id AND c.estado='aprobada')
          AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=poa_transicion.poa_id AND c.institucion_id=poa_transicion.institucion_id AND c.estado='pendiente'))
        OR (accion='devolver' AND estado_anterior='consolidado' AND estado_nuevo='observado')
        OR (accion='rechazar' AND estado_anterior='consolidado' AND estado_nuevo='rechazado')
      ELSE false END);

