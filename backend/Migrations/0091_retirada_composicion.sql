-- RF-029. La retirada conserva la selección y la decisión previa de Dirección de Área.
ALTER TABLE sisplan.poa_composicion_area DROP CONSTRAINT poa_composicion_area_estado_check,
    ADD CONSTRAINT poa_composicion_area_estado_check
    CHECK (estado IN ('pendiente','aprobada','observada','rechazada','publicada','retirada'));
ALTER TABLE sisplan.poa_transicion ADD COLUMN composicion_id uuid,
    ADD FOREIGN KEY (institucion_id,composicion_id) REFERENCES sisplan.poa_composicion_area(institucion_id,id);

-- SECURITY INVOKER. La consulta de la última solicitud usa las políticas de lectura.
CREATE FUNCTION sisplan.puede_retirar_composicion(solicitud uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT EXISTS (
        SELECT FROM sisplan.poa_composicion_area c
        JOIN sisplan.poa p ON (p.institucion_id,p.id)=(c.institucion_id,c.poa_id)
        WHERE c.id=solicitud AND c.institucion_id=sisplan.institucion_actual()
          AND sisplan.rol_modulo('poa')='ResponsableArea'
          AND c.dependencia_id=sisplan.dependencia_actual()
          AND c.emisor=current_setting('sisplan.emisor') AND c.sujeto=current_setting('sisplan.sujeto')
          AND c.estado IN ('pendiente','aprobada','observada')
          AND p.estado IN ('borrador','formulacion','observado','en_revision','aprobado_area','consolidado')
          AND NOT EXISTS (SELECT FROM sisplan.poa_version_oficial o WHERE o.poa_id=p.id)
          AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area n
              WHERE n.poa_id=p.id AND n.dependencia_id=c.dependencia_id
                AND (n.creada_en,n.id)>(c.creada_en,c.id))
    );
$$;
REVOKE ALL ON FUNCTION sisplan.puede_retirar_composicion(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.puede_retirar_composicion(uuid) TO sisplan_app;

CREATE POLICY retirar_composicion ON sisplan.poa_composicion_area FOR UPDATE TO sisplan_app
    USING (sisplan.puede_retirar_composicion(id))
    WITH CHECK (institucion_id=sisplan.institucion_actual() AND estado='retirada'
        AND sisplan.rol_modulo('poa')='ResponsableArea' AND dependencia_id=sisplan.dependencia_actual()
        AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'));

CREATE POLICY registrar_retirada ON sisplan.poa_transicion FOR INSERT TO sisplan_app
    WITH CHECK (accion='retirar' AND institucion_id=sisplan.institucion_actual()
        AND sisplan.rol_modulo('poa')='ResponsableArea'
        AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
        AND estado_nuevo IN ('borrador','formulacion','observado')
        AND EXISTS (SELECT FROM sisplan.poa_composicion_area c
            WHERE c.id=poa_transicion.composicion_id AND c.poa_id=poa_transicion.poa_id
              AND c.estado='retirada' AND c.dependencia_id=sisplan.dependencia_actual()
              AND c.emisor=poa_transicion.emisor AND c.sujeto=poa_transicion.sujeto));
