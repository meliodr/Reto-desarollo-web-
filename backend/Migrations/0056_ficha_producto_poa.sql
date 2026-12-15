ALTER TABLE sisplan.poa_producto
    ADD COLUMN descripcion text CHECK (char_length(descripcion) BETWEEN 1 AND 2000),
    ADD COLUMN responsable_principal_emisor text,
    ADD COLUMN responsable_principal_sujeto text,
    ADD CONSTRAINT responsable_principal_completo CHECK (
        (responsable_principal_emisor IS NULL) = (responsable_principal_sujeto IS NULL)
    ),
    ADD FOREIGN KEY (responsable_principal_emisor, responsable_principal_sujeto, institucion_id)
        REFERENCES sisplan.membresia (emisor, sujeto, institucion_id);
