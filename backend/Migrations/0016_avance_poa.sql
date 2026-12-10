ALTER TABLE sisplan.poa_actividad ADD UNIQUE (institucion_id, poa_id, id);

CREATE TABLE sisplan.poa_avance (
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    actividad_id uuid NOT NULL,
    id uuid NOT NULL,
    fecha date NOT NULL,
    cantidad numeric(16,4) NOT NULL CHECK (cantidad >= 0),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (institucion_id, poa_id, actividad_id, id),
    FOREIGN KEY (institucion_id, poa_id, actividad_id)
        REFERENCES sisplan.poa_actividad(institucion_id, poa_id, id)
);

ALTER TABLE sisplan.poa_avance ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_avance FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.poa_avance FOR SELECT TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual()
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_avance.poa_id)
);
CREATE POLICY alta ON sisplan.poa_avance FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') = 'ResponsableArea'
    AND emisor = current_setting('sisplan.emisor', true)
    AND sujeto = current_setting('sisplan.sujeto', true)
    AND EXISTS (
        SELECT FROM sisplan.poa_actividad a JOIN sisplan.poa p ON p.id = a.poa_id
        WHERE a.id = poa_avance.actividad_id AND a.poa_id = poa_avance.poa_id
          AND p.estado IN ('publicado', 'en_ejecucion')
          AND poa_avance.fecha BETWEEN a.fecha_inicio AND a.fecha_fin
          AND (a.responsable_emisor, a.responsable_sujeto) = (poa_avance.emisor, poa_avance.sujeto)
    )
);
GRANT SELECT, INSERT ON sisplan.poa_avance TO sisplan_app;
CREATE TRIGGER auditar_cambios AFTER INSERT ON sisplan.poa_avance
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
