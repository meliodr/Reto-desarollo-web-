-- RF-023/041/052. Proyección inmutable de la bitácora, con el mismo ámbito
-- de lectura que el producto. No se concede acceso a la bitácora completa.
CREATE TABLE sisplan.poa_revision_producto (
    auditoria_id bigint PRIMARY KEY REFERENCES sisplan.auditoria(id),
    institucion_id uuid NOT NULL,
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    revision bigint NOT NULL,
    anterior text NOT NULL,
    estado text NOT NULL,
    motivo text,
    fecha timestamptz NOT NULL,
    emisor text NOT NULL,
    sujeto text NOT NULL
);
CREATE INDEX revision_producto_orden ON sisplan.poa_revision_producto(institucion_id,poa_id,producto_id,auditoria_id);
ALTER TABLE sisplan.poa_revision_producto ENABLE ROW LEVEL SECURITY;
CREATE POLICY producto_visible ON sisplan.poa_revision_producto FOR SELECT TO sisplan_app
USING (institucion_id=sisplan.institucion_actual() AND EXISTS (
    SELECT FROM sisplan.poa_producto p WHERE (p.institucion_id,p.poa_id,p.id) =
        (poa_revision_producto.institucion_id,poa_revision_producto.poa_id,poa_revision_producto.producto_id)));
GRANT SELECT ON sisplan.poa_revision_producto TO sisplan_app;

CREATE FUNCTION sisplan.proyectar_revision(a sisplan.auditoria)
RETURNS sisplan.poa_revision_producto LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
    SELECT a.id,a.institucion_id,(a.nuevo->>'poa_id')::uuid,(a.nuevo->>'producto_id')::uuid,
           (a.nuevo->>'revision')::bigint,coalesce(a.anterior->>'estado','borrador'),a.nuevo->>'estado',
           a.nuevo->>'motivo',a.fecha,a.emisor,a.sujeto
$$;
INSERT INTO sisplan.poa_revision_producto
SELECT (sisplan.proyectar_revision(a)).* FROM sisplan.auditoria a
WHERE a.entidad='poa_producto_flujo' AND a.nuevo IS NOT NULL;

CREATE FUNCTION sisplan.guardar_revision_producto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    INSERT INTO sisplan.poa_revision_producto SELECT (sisplan.proyectar_revision(NEW)).*;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION sisplan.guardar_revision_producto() FROM PUBLIC;
CREATE TRIGGER revision_producto AFTER INSERT ON sisplan.auditoria
FOR EACH ROW WHEN (NEW.entidad='poa_producto_flujo' AND NEW.nuevo IS NOT NULL)
EXECUTE FUNCTION sisplan.guardar_revision_producto();
