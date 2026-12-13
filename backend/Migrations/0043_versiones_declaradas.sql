-- No adjudicar la versión actual a declaraciones históricas cuyo origen se desconoce.
ALTER TABLE sisplan.poa_ejecucion
 ADD COLUMN poa_version_id uuid REFERENCES sisplan.poa_version_oficial(id),
 ADD COLUMN producto_version_id uuid REFERENCES sisplan.poa_producto_version(id),
 ADD CHECK ((poa_version_id IS NULL) = (producto_version_id IS NULL));