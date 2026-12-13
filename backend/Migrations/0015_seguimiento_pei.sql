CREATE TABLE sisplan.pei_medicion_oficial (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    pei_version_id uuid NOT NULL,
    indicador_id uuid NOT NULL,
    periodo_inicio date NOT NULL,
    periodo_fin date NOT NULL CHECK (periodo_fin >= periodo_inicio),
    valor numeric(16,4) NOT NULL,
    denominador numeric(16,4) CHECK (denominador >= 0),
    valor_calculado numeric,
    cumplimiento_porcentual numeric,
    cumple boolean,
    motivo_calculo text,
    unidad text NOT NULL,
    frecuencia text NOT NULL,
    metodo text NOT NULL,
    meta numeric(16,4) NOT NULL,
    evidencia_url text NOT NULL CHECK (length(evidencia_url) BETWEEN 1 AND 2048),
    estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','validada','observada')),
    motivo_revision text,
    revisada_en timestamptz,
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    FOREIGN KEY (institucion_id,pei_version_id) REFERENCES sisplan.pei_version(institucion_id,id),
    FOREIGN KEY (institucion_id,indicador_id) REFERENCES sisplan.indicador(institucion_id,id)
);

-- Una observación conserva el intento. El reemplazo ocupa el mismo período sin sumar ambos.
CREATE UNIQUE INDEX pei_medicion_periodo_activo
    ON sisplan.pei_medicion_oficial(indicador_id, periodo_inicio) WHERE estado <> 'observada';
CREATE INDEX pei_medicion_por_version ON sisplan.pei_medicion_oficial(pei_version_id, periodo_inicio);

ALTER TABLE sisplan.pei_medicion_oficial ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.pei_medicion_oficial FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.pei_medicion_oficial FOR SELECT TO sisplan_app USING (
    institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('pei')) IS NOT NULL
);
CREATE POLICY alta ON sisplan.pei_medicion_oficial FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('pei')) IN ('AnalistaPlanificacion','Planificador')
    AND emisor=current_setting('sisplan.emisor',true) AND sujeto=current_setting('sisplan.sujeto',true)
    AND estado='pendiente' AND motivo_revision IS NULL AND revisada_en IS NULL
    AND EXISTS (
        SELECT FROM sisplan.indicador i JOIN sisplan.objetivo o ON o.id=i.objetivo_id
        JOIN sisplan.eje e ON e.id=o.eje_id JOIN sisplan.pei_version v ON v.id=e.pei_version_id
        WHERE i.id=indicador_id AND v.id=pei_medicion_oficial.pei_version_id
          AND i.listo_para_medir AND o.activo AND v.estado='publicado'
          AND periodo_inicio >= v.fecha_inicio AND periodo_fin <= v.fecha_fin
    )
);
CREATE POLICY revision ON sisplan.pei_medicion_oficial FOR UPDATE TO sisplan_app USING (
    institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('pei'))='DirectorPlanificacion'
    AND estado='pendiente' AND (emisor,sujeto) <> (current_setting('sisplan.emisor',true),current_setting('sisplan.sujeto',true))
) WITH CHECK (
    institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('pei'))='DirectorPlanificacion'
    AND estado IN ('validada','observada') AND revisada_en IS NOT NULL
);
GRANT SELECT, INSERT, UPDATE (estado,motivo_revision,revisada_en) ON sisplan.pei_medicion_oficial TO sisplan_app;
CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.pei_medicion_oficial
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
