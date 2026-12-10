ALTER TABLE sisplan.poa_avance
    ADD COLUMN corrige_avance_id uuid,
    ADD CONSTRAINT poa_avance_correccion_unica UNIQUE (institucion_id, poa_id, actividad_id, corrige_avance_id),
    ADD CONSTRAINT poa_avance_corrige_revision_fk FOREIGN KEY (institucion_id, poa_id, actividad_id, corrige_avance_id)
        REFERENCES sisplan.poa_avance_revision(institucion_id, poa_id, actividad_id, id);

CREATE POLICY correccion_observada ON sisplan.poa_avance AS RESTRICTIVE FOR INSERT TO sisplan_app WITH CHECK (
    corrige_avance_id IS NULL OR EXISTS (
        SELECT FROM sisplan.poa_avance_revision r
        WHERE (r.institucion_id, r.poa_id, r.actividad_id, r.id) =
            (poa_avance.institucion_id, poa_avance.poa_id, poa_avance.actividad_id, poa_avance.corrige_avance_id)
          AND r.estado = 'observado'
    )
);
