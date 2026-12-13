CREATE TABLE sisplan.poa_continuidad (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 poa_id uuid NOT NULL, producto_id uuid NOT NULL, version_base uuid NOT NULL, anio_destino integer NOT NULL,
 solicitud jsonb NOT NULL, decisiones jsonb NOT NULL DEFAULT '[]',
 estado text NOT NULL DEFAULT 'solicitada' CHECK(estado IN ('solicitada','autorizada','rechazada','retirada','vinculada')),
 poa_destino uuid, producto_destino uuid UNIQUE,
 emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'), sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'), fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(institucion_id,producto_id,version_base) REFERENCES sisplan.poa_producto_version(institucion_id,producto_id,id),
 FOREIGN KEY(institucion_id,poa_id,producto_id) REFERENCES sisplan.poa_producto(institucion_id,poa_id,id),
 FOREIGN KEY(institucion_id,poa_destino,producto_destino) REFERENCES sisplan.poa_producto(institucion_id,poa_id,id),
 CHECK ((estado='vinculada')=(producto_destino IS NOT NULL) AND (poa_destino IS NULL)=(producto_destino IS NULL))
);
CREATE UNIQUE INDEX continuidad_activa ON sisplan.poa_continuidad(producto_id) WHERE estado NOT IN ('rechazada','retirada');
ALTER TABLE sisplan.poa_continuidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_continuidad FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_continuidad AS RESTRICTIVE TO sisplan_app USING(institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_id));
CREATE POLICY leer ON sisplan.poa_continuidad FOR SELECT TO sisplan_app USING(sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','DirectorPlanificacion','Planificador') OR (emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')));
CREATE POLICY presentar ON sisplan.poa_continuidad FOR INSERT TO sisplan_app WITH CHECK(estado='solicitada' AND sisplan.rol_modulo('poa')='ResponsableArea' AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'));
CREATE POLICY resolver ON sisplan.poa_continuidad FOR UPDATE TO sisplan_app USING(estado='solicitada' AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','DirectorPlanificacion','Planificador')) WITH CHECK(estado IN ('autorizada','rechazada'));
CREATE POLICY tramitar ON sisplan.poa_continuidad FOR UPDATE TO sisplan_app USING(estado IN ('solicitada','autorizada') AND sisplan.rol_modulo('poa')='ResponsableArea' AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')) WITH CHECK(estado IN ('retirada','vinculada'));
GRANT SELECT,INSERT,UPDATE(estado,decisiones,poa_destino,producto_destino) ON sisplan.poa_continuidad TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON sisplan.poa_continuidad FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
