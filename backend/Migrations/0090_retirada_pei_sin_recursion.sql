-- La política INSERT de 0082 consultaba su propia tabla al expandirse.
-- Leer el historial mediante la política SELECT del invocador, sin elevar permisos.
CREATE FUNCTION sisplan.puede_retirar_pei(version_id uuid, anterior text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    SELECT coalesce((
        SELECT h.emisor = current_setting('sisplan.emisor', true)
           AND h.sujeto = current_setting('sisplan.sujeto', true)
        FROM sisplan.pei_transicion h
        WHERE h.pei_version_id = version_id AND h.accion = 'enviar'
        ORDER BY h.revision DESC LIMIT 1
    ), false) AND coalesce((
        SELECT h.estado_nuevo = anterior
        FROM sisplan.pei_transicion h
        WHERE h.pei_version_id = version_id
        ORDER BY h.revision DESC LIMIT 1
    ), false);
$$;
REVOKE ALL ON FUNCTION sisplan.puede_retirar_pei(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.puede_retirar_pei(uuid, text) TO sisplan_app;

ALTER POLICY retirada_solicitante ON sisplan.pei_transicion WITH CHECK (
    accion = 'retirar' AND institucion_id = sisplan.institucion_actual()
    AND emisor = current_setting('sisplan.emisor', true) AND sujeto = current_setting('sisplan.sujeto', true)
    AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion', 'Planificador')
    AND estado_anterior IN ('en_revision', 'observado', 'corregido') AND estado_nuevo = 'borrador'
    AND sisplan.puede_retirar_pei(pei_version_id, estado_anterior)
    AND EXISTS (SELECT FROM sisplan.pei_version v
        WHERE v.id = pei_transicion.pei_version_id AND v.estado = 'borrador'
          AND v.revision = pei_transicion.revision)
);
