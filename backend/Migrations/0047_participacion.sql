-- La designación no hereda permisos sobre el POA ni pasa a otra versión del producto.
ALTER TABLE sisplan.membresia DROP CONSTRAINT membresia_rol_check;
ALTER TABLE sisplan.membresia ADD CONSTRAINT membresia_rol_check CHECK (rol IN
 ('SuperAdministrador','AdministradorInstitucional','DirectorPlanificacion','AnalistaPlanificacion',
  'ResponsableArea','DirectorArea','Auditor','MaximaAutoridad','ComiteEstrategico','Planificador','Involucrado'));

CREATE TABLE sisplan.poa_participacion (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 actividad_id uuid NOT NULL REFERENCES sisplan.poa_actividad(id),
 version_id uuid NOT NULL REFERENCES sisplan.poa_producto_version(id),
 emisor text NOT NULL, sujeto text NOT NULL,
 avanzar boolean NOT NULL DEFAULT false, evidenciar boolean NOT NULL DEFAULT false,
 activa boolean NOT NULL DEFAULT true,
 FOREIGN KEY(emisor,sujeto,institucion_id) REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
 UNIQUE(institucion_id,emisor,sujeto,actividad_id,version_id)
);
ALTER TABLE sisplan.poa_participacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_participacion FORCE ROW LEVEL SECURITY;
CREATE POLICY propias ON sisplan.poa_participacion FOR SELECT TO sisplan_app USING (
 institucion_id=sisplan.institucion_actual() AND activa AND sisplan.rol_modulo('poa')='Involucrado'
 AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto'));
GRANT SELECT ON sisplan.poa_participacion TO sisplan_app;
CREATE TRIGGER auditar_participacion AFTER INSERT OR UPDATE OR DELETE ON sisplan.poa_participacion
 FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

CREATE VIEW sisplan.participacion_vigente WITH (security_invoker=true) AS
 SELECT x.actividad_id,x.version_id,x.avanzar,x.evidenciar,ov.poa_id,ov.id poa_version_id,
        pv.contenido->>'nombre' producto,item->>'nombre' actividad,item->>'unidad' unidad,item->'meses' meses
 FROM sisplan.poa_participacion x
 JOIN sisplan.poa_actividad a ON a.id=x.actividad_id AND a.institucion_id=x.institucion_id
 JOIN sisplan.poa_producto_version pv ON pv.id=x.version_id AND pv.producto_id=a.producto_id AND pv.poa_id=a.poa_id
 JOIN sisplan.poa_composicion_producto cp ON cp.version_id=pv.id
 JOIN sisplan.poa_version_oficial ov ON ov.poa_id=a.poa_id AND cp.composicion_id=ANY(ov.composiciones)
 JOIN sisplan.poa p ON p.id=ov.poa_id AND p.estado IN ('publicado','en_ejecucion')
 CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') item
 WHERE item->>'id'=a.id::text AND NOT EXISTS (SELECT FROM sisplan.poa_version_oficial n WHERE n.poa_id=p.id AND n.numero>ov.numero);
GRANT SELECT ON sisplan.participacion_vigente TO sisplan_app;
