-- Configuración por período; las mediciones manuales nunca se actualizan aquí.
CREATE TABLE sisplan.pei_poa_aporte (
    id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    indicador_id uuid NOT NULL,
    actividad_id uuid NOT NULL REFERENCES sisplan.poa_actividad(id),
    inicio date NOT NULL,
    meta_aporte numeric(18,4) CHECK (meta_aporte > 0),
    PRIMARY KEY (indicador_id,inicio,actividad_id),
    FOREIGN KEY (institucion_id,indicador_id) REFERENCES sisplan.indicador(institucion_id,id)
);
ALTER TABLE sisplan.pei_poa_aporte ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.pei_poa_aporte FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.pei_poa_aporte TO sisplan_app USING (
  institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('pei') IN ('AnalistaPlanificacion','Planificador')
  AND sisplan.rol_modulo('poa') IS NOT NULL AND EXISTS (SELECT FROM sisplan.poa_actividad a WHERE a.id=actividad_id AND a.institucion_id=pei_poa_aporte.institucion_id)
);
GRANT SELECT, INSERT, DELETE ON sisplan.pei_poa_aporte TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR DELETE ON sisplan.pei_poa_aporte FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
