-- RF-022/046: permitir seleccionar el modo declarado, sin atribuirle una fórmula.
ALTER TABLE sisplan.poa_actividad DROP CONSTRAINT poa_actividad_regla_check;
ALTER TABLE sisplan.poa_actividad
    ADD CONSTRAINT poa_actividad_regla_check CHECK
        (regla IS NULL OR regla IN ('acumulativa', 'valor_final', 'reduccion', 'maximo', 'promedio'));
