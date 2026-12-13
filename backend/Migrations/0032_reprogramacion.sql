CREATE TABLE sisplan.poa_reprogramacion (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 poa_id uuid NOT NULL, producto_id uuid NOT NULL, actividad_id uuid NOT NULL, version_base uuid NOT NULL,
 origen date NOT NULL, destino date NOT NULL CHECK(destino>origen AND extract(year FROM destino)=extract(year FROM origen) AND extract(day FROM destino)=1),
 cantidad numeric NOT NULL CHECK(cantidad>0 AND scale(cantidad)<=4), motivo text NOT NULL CHECK(length(trim(motivo)) BETWEEN 1 AND 1000),
 original numeric NOT NULL, reconocido numeric NOT NULL, reservado numeric NOT NULL,
 estado text NOT NULL DEFAULT 'solicitada' CHECK(estado IN ('solicitada','remitida','aprobada','rechazada','aplicada','retirada')),
 emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'), sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'), fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(institucion_id,producto_id,version_base) REFERENCES sisplan.poa_producto_version(institucion_id,producto_id,id),
 FOREIGN KEY(institucion_id,poa_id,producto_id) REFERENCES sisplan.poa_producto(institucion_id,poa_id,id)
);
CREATE UNIQUE INDEX reprogramacion_activa ON sisplan.poa_reprogramacion(producto_id) WHERE estado IN ('solicitada','remitida','aprobada');
ALTER TABLE sisplan.poa_reprogramacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_reprogramacion FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_reprogramacion AS RESTRICTIVE TO sisplan_app USING(institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.poa p WHERE p.id=poa_id));
CREATE POLICY lectura ON sisplan.poa_reprogramacion FOR SELECT TO sisplan_app USING(true);
CREATE POLICY solicitud ON sisplan.poa_reprogramacion FOR INSERT TO sisplan_app WITH CHECK(sisplan.rol_modulo('poa')='ResponsableArea' AND estado='solicitada' AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto') AND EXISTS(SELECT FROM sisplan.poa_actividad a WHERE a.id=actividad_id AND a.responsable_emisor=current_setting('sisplan.emisor') AND a.responsable_sujeto=current_setting('sisplan.sujeto')));
GRANT SELECT,INSERT ON sisplan.poa_reprogramacion TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON sisplan.poa_reprogramacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
