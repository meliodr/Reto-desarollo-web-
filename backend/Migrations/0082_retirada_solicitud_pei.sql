-- Amplía la acción admitida sin eliminar planes ni historial.
ALTER TABLE sisplan.pei_transicion DROP CONSTRAINT pei_transicion_accion_check;
ALTER TABLE sisplan.pei_transicion ADD CONSTRAINT pei_transicion_accion_check
    CHECK (accion IN ('enviar','revisar','validar_comite','aprobar','devolver','corregir','publicar','rechazar','retirar'));

-- La política anterior conserva sus permisos. Solo se añade la retirada propia
-- de un trámite pendiente, ya devuelto a borrador en la misma transacción.
CREATE POLICY retirada_solicitante ON sisplan.pei_transicion FOR INSERT TO sisplan_app WITH CHECK (
    accion='retirar' AND institucion_id=sisplan.institucion_actual()
    AND emisor=current_setting('sisplan.emisor',true) AND sujeto=current_setting('sisplan.sujeto',true)
    AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador')
    AND estado_anterior IN ('en_revision','observado','corregido') AND estado_nuevo='borrador'
    AND coalesce((SELECT h.emisor=pei_transicion.emisor AND h.sujeto=pei_transicion.sujeto
        FROM sisplan.pei_transicion h WHERE h.pei_version_id=pei_transicion.pei_version_id AND h.accion='enviar'
        ORDER BY h.revision DESC LIMIT 1),false)
    AND (SELECT h.estado_nuevo FROM sisplan.pei_transicion h WHERE h.pei_version_id=pei_transicion.pei_version_id
        ORDER BY h.revision DESC LIMIT 1) IN ('en_revision','observado','corregido')
    AND EXISTS(SELECT FROM sisplan.pei_version v WHERE v.id=pei_version_id AND v.estado='borrador' AND v.revision=pei_transicion.revision)
);
