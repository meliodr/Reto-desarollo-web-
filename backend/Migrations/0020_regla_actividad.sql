-- Los registros anteriores no tienen regla acreditada; no reclasificarlos.
ALTER TABLE sisplan.poa_actividad ADD COLUMN regla text CHECK (regla IN ('acumulativa', 'valor_final'));