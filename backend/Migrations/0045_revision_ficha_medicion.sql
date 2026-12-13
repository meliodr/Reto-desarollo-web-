-- No atribuir retrospectivamente una revisión a las mediciones históricas.
ALTER TABLE sisplan.pei_medicion_oficial ADD COLUMN revision_ficha bigint CHECK (revision_ficha > 0);