-- RF-002/018: conservar la pertenencia de cada producto por separado del expediente anual.
ALTER TABLE sisplan.poa_producto ADD COLUMN dependencia_id uuid;
ALTER TABLE sisplan.poa NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_producto NO FORCE ROW LEVEL SECURITY;

UPDATE sisplan.poa_producto producto SET dependencia_id = poa.dependencia_id
FROM sisplan.poa poa
WHERE (poa.institucion_id, poa.id) = (producto.institucion_id, producto.poa_id)
  AND poa.dependencia_id IS NOT NULL;

ALTER TABLE sisplan.poa FORCE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_producto FORCE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_producto ADD FOREIGN KEY (institucion_id, dependencia_id)
    REFERENCES sisplan.dependencia(institucion_id, id);
CREATE INDEX poa_producto_por_area ON sisplan.poa_producto(poa_id, dependencia_id);

CREATE POLICY area_producto ON sisplan.poa_producto AS RESTRICTIVE TO sisplan_app
    USING (sisplan.dependencia_actual() IS NULL OR dependencia_id = sisplan.dependencia_actual())
    WITH CHECK (sisplan.dependencia_actual() IS NULL OR dependencia_id = sisplan.dependencia_actual());
