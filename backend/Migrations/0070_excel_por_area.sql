-- RF-061/062. Una revisión se vincula al área elegida al cargar el libro.
-- Las revisiones antiguas sin área se conservan para auditoría. Una nueva
-- revisión, una vez asignada la dependencia, requiere una nueva carga.
ALTER TABLE sisplan.poa_importacion
    ADD COLUMN dependencia_id uuid,
    ADD FOREIGN KEY (institucion_id,dependencia_id) REFERENCES sisplan.dependencia(institucion_id,id),
    DROP CONSTRAINT poa_importacion_poa_id_huella_key,
    ADD UNIQUE (poa_id,dependencia_id,huella);
ALTER TABLE sisplan.poa_importacion DISABLE TRIGGER auditar_importacion;
UPDATE sisplan.poa_importacion i SET dependencia_id=p.dependencia_id
    FROM sisplan.poa p WHERE p.id=i.poa_id AND p.institucion_id=i.institucion_id;
ALTER TABLE sisplan.poa_importacion ENABLE TRIGGER auditar_importacion;

ALTER POLICY alcance_revision_excel ON sisplan.poa_importacion USING (
    sisplan.dependencia_actual() IS NULL OR dependencia_id=sisplan.dependencia_actual()
) WITH CHECK (
    (sisplan.dependencia_actual() IS NULL OR dependencia_id=sisplan.dependencia_actual())
    AND EXISTS (SELECT FROM sisplan.dependencia d
        WHERE d.institucion_id=poa_importacion.institucion_id AND d.id=poa_importacion.dependencia_id AND d.activa)
    AND (EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_importacion.poa_id
        AND p.institucion_id=poa_importacion.institucion_id AND p.dependencia_id=poa_importacion.dependencia_id)
      OR EXISTS (SELECT FROM sisplan.poa_area_formulacion a WHERE a.poa_id=poa_importacion.poa_id
        AND a.institucion_id=poa_importacion.institucion_id AND a.dependencia_id=poa_importacion.dependencia_id))
);
