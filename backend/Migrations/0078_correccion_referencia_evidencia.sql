-- RF-039/043: freeze the narrowly authorized evidence field/value in the request history.
ALTER TABLE sisplan.poa_correccion_evidencia
    ADD COLUMN campo text,
    ADD COLUMN valor text;

ALTER TABLE sisplan.poa_correccion_evidencia
    ADD CONSTRAINT correccion_campo_permitido
        CHECK (campo IS NULL OR campo IN ('referencia','tipo')),
    ADD CONSTRAINT correccion_valor_formato
        CHECK ((campo IS NULL AND valor IS NULL) OR (campo IS NOT NULL AND valor IS NOT NULL AND char_length(btrim(valor)) BETWEEN 1 AND 2048)),
    ADD CONSTRAINT correccion_tipo_valido
        CHECK (campo IS DISTINCT FROM 'tipo' OR valor IN ('pdf','excel','imagen','acta','contrato','url'));

-- Existing detail-only requests remain valid and retain their historical contract.
-- New structured requests carry their exact field/value on every workflow event.
