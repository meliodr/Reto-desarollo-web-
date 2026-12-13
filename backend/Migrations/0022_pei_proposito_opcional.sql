-- Los textos pueden quedar vacíos al formular; ninguna versión histórica se reescribe.
ALTER TABLE sisplan.pei_version
    DROP CONSTRAINT pei_version_mision_check,
    DROP CONSTRAINT pei_version_vision_check,
    DROP CONSTRAINT pei_version_valores_check,
    ADD CHECK (char_length(btrim(mision)) <= 4000),
    ADD CHECK (char_length(btrim(vision)) <= 4000),
    ADD CHECK (char_length(btrim(valores)) <= 4000);