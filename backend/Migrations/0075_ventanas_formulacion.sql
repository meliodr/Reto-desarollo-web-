CREATE TABLE sisplan.ventana_formulacion (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual() REFERENCES sisplan.institucion(id),
    tipo text NOT NULL CHECK (tipo IN ('poa','pei')),
    anio_inicio integer NOT NULL CHECK (anio_inicio BETWEEN 1 AND 9999),
    anio_fin integer NOT NULL CHECK (anio_fin BETWEEN anio_inicio AND 9999),
    estado text NOT NULL DEFAULT 'propuesta' CHECK (estado IN ('propuesta','autorizada')),
    propuesta_emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    propuesta_sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    comentario text CHECK (comentario IS NULL OR length(comentario) <= 2000),
    comentario_emisor text,
    comentario_sujeto text,
    autorizacion_emisor text,
    autorizacion_sujeto text,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    autorizada_en timestamptz,
    FOREIGN KEY (propuesta_emisor,propuesta_sujeto,institucion_id) REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    FOREIGN KEY (comentario_emisor,comentario_sujeto,institucion_id) REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    FOREIGN KEY (autorizacion_emisor,autorizacion_sujeto,institucion_id) REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    CHECK ((estado='autorizada') = (autorizada_en IS NOT NULL AND autorizacion_emisor IS NOT NULL AND autorizacion_sujeto IS NOT NULL)),
    CHECK ((comentario_emisor IS NULL) = (comentario_sujeto IS NULL))
);
ALTER TABLE sisplan.ventana_formulacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.ventana_formulacion FORCE ROW LEVEL SECURITY;
CREATE POLICY consultar_ventanas_formulacion ON sisplan.ventana_formulacion FOR SELECT TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual());
CREATE POLICY proponer_ventana_formulacion ON sisplan.ventana_formulacion FOR INSERT TO sisplan_app
    WITH CHECK (institucion_id=sisplan.institucion_actual()
      AND estado='propuesta' AND autorizada_en IS NULL AND autorizacion_emisor IS NULL
      AND propuesta_emisor=current_setting('sisplan.emisor',true)
      AND propuesta_sujeto=current_setting('sisplan.sujeto',true)
      AND EXISTS (SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual()
          AND actor.rol IN ('AnalistaPlanificacion','DirectorPlanificacion')));
CREATE POLICY comentar_ventana_formulacion ON sisplan.ventana_formulacion FOR UPDATE TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual() AND estado='propuesta'
      AND EXISTS (SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual() AND actor.rol='AdministradorInstitucional'))
    WITH CHECK (institucion_id=sisplan.institucion_actual() AND estado='propuesta');
CREATE POLICY autorizar_ventana_formulacion ON sisplan.ventana_formulacion FOR UPDATE TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual() AND estado='propuesta'
      AND EXISTS (SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual() AND actor.rol='DirectorPlanificacion'))
    WITH CHECK (institucion_id=sisplan.institucion_actual() AND estado='autorizada');
GRANT SELECT,INSERT ON sisplan.ventana_formulacion TO sisplan_app;
GRANT UPDATE (comentario,comentario_emisor,comentario_sujeto,estado,autorizacion_emisor,autorizacion_sujeto,autorizada_en)
    ON sisplan.ventana_formulacion TO sisplan_app;
CREATE TRIGGER auditar_ventana_formulacion AFTER INSERT OR UPDATE ON sisplan.ventana_formulacion
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
