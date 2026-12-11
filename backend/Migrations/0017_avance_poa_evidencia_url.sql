ALTER TABLE sisplan.poa_avance ADD COLUMN evidencia_url text
    CHECK (evidencia_url IS NULL OR
        (length(evidencia_url) <= 2048 AND evidencia_url ~ '^https://[^[:space:]]+$'));
