CREATE TABLE sisplan.poa_avance_revision (
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    actividad_id uuid NOT NULL,
    id uuid NOT NULL,
    estado text NOT NULL CHECK (estado IN ('validado', 'observado')),
    motivo text CHECK (length(motivo) BETWEEN 1 AND 1000),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    fecha_revision timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (institucion_id, poa_id, actividad_id, id),
    CHECK (estado <> 'observado' OR NULLIF(btrim(motivo), '') IS NOT NULL),
    FOREIGN KEY (institucion_id, poa_id, actividad_id, id)
        REFERENCES sisplan.poa_avance(institucion_id, poa_id, actividad_id, id)
);
ALTER TABLE sisplan.poa_avance_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_avance_revision FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.poa_avance_revision FOR SELECT TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual()
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_avance_revision.poa_id)
);
CREATE POLICY alta ON sisplan.poa_avance_revision FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='DirectorArea'
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND EXISTS (
        SELECT FROM sisplan.poa p JOIN sisplan.poa_avance v ON v.poa_id=p.id
        WHERE p.id=poa_avance_revision.poa_id AND p.dependencia_id=sisplan.dependencia_actual()
          AND p.estado IN ('publicado', 'en_ejecucion') AND v.id=poa_avance_revision.id
          AND v.actividad_id=poa_avance_revision.actividad_id
          AND (v.emisor,v.sujeto) <> (poa_avance_revision.emisor,poa_avance_revision.sujeto)
    )
);
GRANT SELECT, INSERT ON sisplan.poa_avance_revision TO sisplan_app;
CREATE TRIGGER auditar_cambios AFTER INSERT ON sisplan.poa_avance_revision
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
