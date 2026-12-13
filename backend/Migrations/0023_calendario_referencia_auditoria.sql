-- La bitácora usa id como referencia. Una aprobación identifica la propuesta exacta.
ALTER TABLE sisplan.calendario_aprobado
    ADD COLUMN id uuid GENERATED ALWAYS AS (calendario_id) STORED;
