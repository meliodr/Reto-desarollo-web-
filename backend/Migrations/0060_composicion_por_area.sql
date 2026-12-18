-- La aprobación de un área no debe cerrar las fichas de las otras áreas.
CREATE POLICY aprobacion_area_independiente ON sisplan.poa_transicion FOR INSERT TO sisplan_app
WITH CHECK (accion='aprobar_area' AND estado_anterior=estado_nuevo
    AND estado_anterior IN ('borrador','formulacion','observado')
    AND institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='MaximaAutoridad'
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_transicion.poa_id
        AND p.institucion_id=poa_transicion.institucion_id AND p.formulacion_multi_area));
