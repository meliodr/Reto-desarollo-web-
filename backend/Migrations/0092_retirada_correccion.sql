-- RF-029/043. La retirada ocupa el mismo paso que la decisión con la que compite.
ALTER TABLE sisplan.poa_correccion_evidencia DROP CONSTRAINT poa_correccion_evidencia_check,
    ADD CONSTRAINT correccion_paso_accion CHECK (
        (paso=1 AND id=expediente AND accion='solicitar')
        OR (paso=2 AND accion IN ('remitir','denegar','retirar'))
        OR (paso=3 AND accion IN ('autorizar','denegar','retirar'))
        OR (paso=4 AND accion='corregir')
        OR (paso=5 AND accion IN ('validar','observar')));

CREATE OR REPLACE VIEW sisplan.poa_correccion_abierta WITH (security_invoker=true) AS
    SELECT h.expediente,h.evidencia_id FROM sisplan.poa_correccion_evidencia h
    WHERE h.paso=1 AND NOT EXISTS (
        SELECT FROM sisplan.poa_correccion_evidencia fin WHERE fin.expediente=h.expediente
          AND (fin.paso=5 OR fin.accion IN ('denegar','retirar')));

CREATE FUNCTION sisplan.paso_retirada_correccion(solicitud uuid, evidencia uuid) RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT CASE ultimo.accion WHEN 'solicitar' THEN 2 WHEN 'remitir' THEN 3 END
    FROM sisplan.poa_correccion_evidencia inicial
    JOIN sisplan.poa_evidencia v ON v.id=inicial.evidencia_id
    JOIN LATERAL (SELECT h.accion FROM sisplan.poa_correccion_evidencia h
        WHERE h.expediente=inicial.expediente ORDER BY h.paso DESC LIMIT 1) ultimo ON true
    WHERE inicial.id=solicitud AND inicial.paso=1 AND inicial.evidencia_id=evidencia
      AND inicial.institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='ResponsableArea'
      AND inicial.emisor=current_setting('sisplan.emisor') AND inicial.sujeto=current_setting('sisplan.sujeto')
      AND v.autor_emisor=inicial.emisor AND v.autor_sujeto=inicial.sujeto
      AND NOT EXISTS (SELECT FROM sisplan.poa_regularizacion r WHERE r.evidencia_id=v.id);
$$;
REVOKE ALL ON FUNCTION sisplan.paso_retirada_correccion(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.paso_retirada_correccion(uuid,uuid) TO sisplan_app;

-- La política de registro original reservaba los pasos 2 y 3 a los revisores.
DROP POLICY registrar ON sisplan.poa_correccion_evidencia;
CREATE POLICY registrar ON sisplan.poa_correccion_evidencia FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=sisplan.institucion_actual()
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND EXISTS (SELECT FROM sisplan.poa_evidencia v WHERE v.id=evidencia_id
        AND (paso NOT IN (1,4) OR (v.autor_emisor=emisor AND v.autor_sujeto=sujeto)))
    AND CASE
        WHEN accion='retirar' THEN paso=sisplan.paso_retirada_correccion(expediente,evidencia_id)
        WHEN paso=2 THEN sisplan.rol_modulo('poa')='DirectorArea'
        WHEN paso=3 THEN sisplan.rol_modulo('poa') IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador')
        WHEN paso=5 THEN sisplan.rol_modulo('poa') IN ('DirectorArea','DirectorPlanificacion')
        ELSE sisplan.rol_modulo('poa')='ResponsableArea' END);
