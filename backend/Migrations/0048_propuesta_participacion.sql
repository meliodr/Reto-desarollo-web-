-- RF-019: el responsable propone involucrados durante la formulación. El Director de Área
-- autoriza las propuestas de su ámbito al elevar el producto, y la participación nace
-- con la versión técnica aprobada. Una propuesta no concede acceso por sí sola.
ALTER TABLE sisplan.poa_participacion ADD COLUMN responsabilidad text
    CHECK (responsabilidad IS NULL OR char_length(btrim(responsabilidad)) BETWEEN 1 AND 500);

CREATE TABLE sisplan.poa_participacion_propuesta (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    actividad_id uuid NOT NULL REFERENCES sisplan.poa_actividad(id),
    emisor text NOT NULL,
    sujeto text NOT NULL,
    responsabilidad text NOT NULL CHECK (char_length(btrim(responsabilidad)) BETWEEN 1 AND 500),
    avanzar boolean NOT NULL,
    evidenciar boolean NOT NULL,
    estado text NOT NULL DEFAULT 'propuesta' CHECK (estado IN ('propuesta','autorizada','retirada')),
    propuesta_por text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    propuesta_en timestamptz NOT NULL DEFAULT now(),
    decidida_por text,
    decidida_en timestamptz,
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    FOREIGN KEY (emisor, sujeto, institucion_id) REFERENCES sisplan.membresia(emisor, sujeto, institucion_id),
    CHECK ((estado = 'propuesta') = (decidida_por IS NULL AND decidida_en IS NULL))
);
-- La misma persona puede tener funciones en varias actividades, pero una sola propuesta vigente por actividad.
CREATE UNIQUE INDEX poa_participacion_propuesta_vigente
    ON sisplan.poa_participacion_propuesta(institucion_id, actividad_id, emisor, sujeto) WHERE estado <> 'retirada';

ALTER TABLE sisplan.poa_participacion_propuesta ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_participacion_propuesta FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.poa_participacion_propuesta FOR SELECT TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_participacion_propuesta.poa_id
        AND p.institucion_id = poa_participacion_propuesta.institucion_id));
CREATE POLICY alta ON sisplan.poa_participacion_propuesta FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = (SELECT sisplan.institucion_actual()) AND estado = 'propuesta'
    AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_participacion_propuesta.poa_id
        AND p.institucion_id = poa_participacion_propuesta.institucion_id));
CREATE POLICY decision ON sisplan.poa_participacion_propuesta FOR UPDATE TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion','DirectorArea')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_participacion_propuesta.poa_id
        AND p.institucion_id = poa_participacion_propuesta.institucion_id)
) WITH CHECK (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND CASE (SELECT sisplan.rol_modulo('poa'))
        WHEN 'DirectorArea' THEN estado = 'autorizada'
        WHEN 'DirectorPlanificacion' THEN estado = 'retirada'
        WHEN 'AnalistaPlanificacion' THEN estado = 'retirada'
        WHEN 'Planificador' THEN estado = 'retirada'
        WHEN 'ResponsableArea' THEN estado = 'retirada'
        ELSE false END);
GRANT SELECT, INSERT, UPDATE ON sisplan.poa_participacion_propuesta TO sisplan_app;
CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.poa_participacion_propuesta
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- Al aprobar técnicamente el producto, Planificación incorpora las propuestas autorizadas a su versión.
CREATE POLICY alta_aprobacion ON sisplan.poa_participacion FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id = (SELECT sisplan.institucion_actual())
    AND (SELECT sisplan.rol_modulo('poa')) = 'DirectorPlanificacion'
    AND EXISTS (SELECT FROM sisplan.poa_participacion_propuesta pr
        WHERE pr.actividad_id = poa_participacion.actividad_id AND pr.emisor = poa_participacion.emisor
          AND pr.sujeto = poa_participacion.sujeto AND pr.estado = 'autorizada'));
GRANT INSERT ON sisplan.poa_participacion TO sisplan_app;

-- Solo se enumeran personas con acceso activo de Involucrado; la tabla de membresías no se entrega al cliente.
CREATE FUNCTION sisplan.involucrados_poa()
RETURNS TABLE(emisor text, sujeto text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.emisor, m.sujeto
    FROM sisplan.membresia m
    WHERE m.institucion_id = sisplan.institucion_actual() AND m.rol = 'Involucrado' AND m.activa
      AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion','DirectorArea')
    ORDER BY m.emisor, m.sujeto
$$;
REVOKE ALL ON FUNCTION sisplan.involucrados_poa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.involucrados_poa() TO sisplan_app;

-- La consulta del involucrado muestra la responsabilidad autorizada.
CREATE OR REPLACE VIEW sisplan.participacion_vigente WITH (security_invoker=true) AS
 SELECT x.actividad_id,x.version_id,x.avanzar,x.evidenciar,ov.poa_id,ov.id poa_version_id,
        pv.contenido->>'nombre' producto,item->>'nombre' actividad,item->>'unidad' unidad,item->'meses' meses,
        x.responsabilidad
 FROM sisplan.poa_participacion x
 JOIN sisplan.poa_actividad a ON a.id=x.actividad_id AND a.institucion_id=x.institucion_id
 JOIN sisplan.poa_producto_version pv ON pv.id=x.version_id AND pv.producto_id=a.producto_id AND pv.poa_id=a.poa_id
 JOIN sisplan.poa_composicion_producto cp ON cp.version_id=pv.id
 JOIN sisplan.poa_version_oficial ov ON ov.poa_id=a.poa_id AND cp.composicion_id=ANY(ov.composiciones)
 JOIN sisplan.poa p ON p.id=ov.poa_id AND p.estado IN ('publicado','en_ejecucion')
 CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') item
 WHERE item->>'id'=a.id::text AND NOT EXISTS (SELECT FROM sisplan.poa_version_oficial n WHERE n.poa_id=p.id AND n.numero>ov.numero);
