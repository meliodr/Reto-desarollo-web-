ALTER TABLE sisplan.poa_actividad
    ADD COLUMN indicador_operativo text CHECK (char_length(indicador_operativo) BETWEEN 1 AND 250),
    ADD COLUMN medio_verificacion text CHECK (char_length(medio_verificacion) BETWEEN 1 AND 500),
    ADD COLUMN tareas text CHECK (char_length(tareas) BETWEEN 1 AND 2000);
