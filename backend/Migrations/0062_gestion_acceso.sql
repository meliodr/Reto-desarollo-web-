-- RF-006/007: las cuentas solo se eligen de membresías ya verificadas.
-- La baja se aplica exclusivamente al aprobar la solicitud.
CREATE TABLE sisplan.solicitud_acceso (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    solicitante_emisor text NOT NULL,
    solicitante_sujeto text NOT NULL,
    objetivo_emisor text NOT NULL,
    objetivo_sujeto text NOT NULL,
    operacion text NOT NULL CHECK (operacion IN ('deshabilitar','reactivar')),
    estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada')),
    motivo text NOT NULL CHECK (btrim(motivo) <> '' AND length(motivo) <= 1000),
    decision_emisor text,
    decision_sujeto text,
    observacion text CHECK (observacion IS NULL OR length(observacion) <= 1000),
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    decidida_en timestamptz,
    FOREIGN KEY (solicitante_emisor,solicitante_sujeto,institucion_id)
        REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    FOREIGN KEY (objetivo_emisor,objetivo_sujeto,institucion_id)
        REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    FOREIGN KEY (decision_emisor,decision_sujeto,institucion_id)
        REFERENCES sisplan.membresia(emisor,sujeto,institucion_id),
    CHECK ((estado='pendiente') = (decidida_en IS NULL)),
    CHECK ((estado='pendiente') = (decision_emisor IS NULL AND decision_sujeto IS NULL)),
    CHECK ((decision_emisor IS NULL) = (decision_sujeto IS NULL)),
    CHECK (solicitante_emisor <> objetivo_emisor OR solicitante_sujeto <> objetivo_sujeto)
);
CREATE UNIQUE INDEX solicitud_acceso_pendiente_objetivo
    ON sisplan.solicitud_acceso(institucion_id,objetivo_emisor,objetivo_sujeto)
    WHERE estado='pendiente';

ALTER TABLE sisplan.membresia ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.membresia FORCE ROW LEVEL SECURITY;
CREATE POLICY administracion_membresias_lectura ON sisplan.membresia FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND EXISTS (
        SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual()
          AND actor.rol IN ('AdministradorInstitucional','SuperAdministrador')));
CREATE POLICY aprobacion_membresias ON sisplan.membresia FOR UPDATE TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual() AND EXISTS (
        SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual() AND actor.rol='SuperAdministrador')
      AND EXISTS (SELECT FROM sisplan.solicitud_acceso solicitud
        WHERE solicitud.institucion_id=membresia.institucion_id
          AND solicitud.objetivo_emisor=membresia.emisor AND solicitud.objetivo_sujeto=membresia.sujeto
          AND solicitud.estado='aprobada'
          AND solicitud.operacion=CASE WHEN membresia.activa THEN 'deshabilitar' ELSE 'reactivar' END
          AND solicitud.decision_emisor=current_setting('sisplan.emisor',true)
          AND solicitud.decision_sujeto=current_setting('sisplan.sujeto',true)))
    WITH CHECK (institucion_id=sisplan.institucion_actual());
GRANT UPDATE (activa) ON sisplan.membresia TO sisplan_app;

ALTER TABLE sisplan.solicitud_acceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.solicitud_acceso FORCE ROW LEVEL SECURITY;
CREATE POLICY consultar_solicitudes_acceso ON sisplan.solicitud_acceso FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND EXISTS (
        SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual()
          AND (actor.rol='SuperAdministrador' OR
              (actor.rol='AdministradorInstitucional' AND solicitante_emisor=current_setting('sisplan.emisor',true)
               AND solicitante_sujeto=current_setting('sisplan.sujeto',true))))) ;
CREATE POLICY solicitar_acceso ON sisplan.solicitud_acceso FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual()
    AND solicitante_emisor=current_setting('sisplan.emisor',true)
    AND solicitante_sujeto=current_setting('sisplan.sujeto',true)
    AND estado='pendiente' AND decision_emisor IS NULL AND decision_sujeto IS NULL AND decidida_en IS NULL
    AND EXISTS (SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual() AND actor.rol='AdministradorInstitucional')
    AND EXISTS (SELECT FROM sisplan.membresia objetivo
        WHERE objetivo.institucion_id=sisplan.institucion_actual()
          AND objetivo.emisor=objetivo_emisor AND objetivo.sujeto=objetivo_sujeto
          AND objetivo.rol<>'SuperAdministrador'
          AND ((operacion='deshabilitar' AND objetivo.activa)
            OR (operacion='reactivar' AND NOT objetivo.activa))));
CREATE POLICY decidir_solicitud_acceso ON sisplan.solicitud_acceso FOR UPDATE TO sisplan_app
    USING (institucion_id=sisplan.institucion_actual() AND estado='pendiente' AND EXISTS (
        SELECT FROM sisplan.membresias_actuales() actor
        WHERE actor.institucion_id=sisplan.institucion_actual() AND actor.rol='SuperAdministrador'))
    WITH CHECK (institucion_id=sisplan.institucion_actual() AND estado IN ('aprobada','rechazada')
        AND decision_emisor=current_setting('sisplan.emisor',true)
        AND decision_sujeto=current_setting('sisplan.sujeto',true));
GRANT SELECT,INSERT ON sisplan.solicitud_acceso TO sisplan_app;
GRANT UPDATE (estado,decision_emisor,decision_sujeto,observacion,decidida_en)
    ON sisplan.solicitud_acceso TO sisplan_app;
CREATE TRIGGER auditar_solicitud_acceso AFTER INSERT OR UPDATE ON sisplan.solicitud_acceso
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
