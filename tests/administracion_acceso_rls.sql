BEGIN;
INSERT INTO sisplan.institucion(id,nombre) VALUES
 ('00000000-0062-4000-8000-000000000001','RF-0062 prueba aislada');
INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol) VALUES
 ('https://idp.invalid','admin-0062','00000000-0062-4000-8000-000000000001','AdministradorInstitucional'),
 ('https://idp.invalid','super-0062','00000000-0062-4000-8000-000000000001','SuperAdministrador'),
 ('https://idp.invalid','persona-0062','00000000-0062-4000-8000-000000000001','AnalistaPlanificacion');

SET LOCAL ROLE sisplan_app;
DO $$
DECLARE
    solicitud uuid;
    filas integer;
    v_activa boolean;
BEGIN
    PERFORM set_config('sisplan.emisor','https://idp.invalid',true);
    PERFORM set_config('sisplan.sujeto','admin-0062',true);
    PERFORM set_config('sisplan.institucion_id','00000000-0062-4000-8000-000000000001',true);
    SELECT count(*) INTO filas FROM sisplan.membresia
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    IF filas<>1 THEN RAISE EXCEPTION 'el administrador no encontró la membresía verificada'; END IF;

    INSERT INTO sisplan.solicitud_acceso(institucion_id,solicitante_emisor,solicitante_sujeto,
        objetivo_emisor,objetivo_sujeto,operacion,motivo)
    VALUES(sisplan.institucion_actual(),'https://idp.invalid','admin-0062',
        'https://idp.invalid','persona-0062','deshabilitar','Cambio de responsabilidad') RETURNING id INTO solicitud;
    UPDATE sisplan.membresia SET activa=false
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    GET DIAGNOSTICS filas=ROW_COUNT;
    IF filas<>0 THEN RAISE EXCEPTION 'el administrador alteró directamente la membresía'; END IF;

    PERFORM set_config('sisplan.sujeto','super-0062',true);
    UPDATE sisplan.solicitud_acceso SET estado='aprobada',decision_emisor='https://idp.invalid',
        decision_sujeto='super-0062',decidida_en=clock_timestamp()
      WHERE id=solicitud AND estado='pendiente';
    UPDATE sisplan.membresia SET activa=false
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    GET DIAGNOSTICS filas=ROW_COUNT;
    IF filas<>1 THEN RAISE EXCEPTION 'la aprobación no deshabilitó la membresía'; END IF;

    PERFORM set_config('sisplan.sujeto','admin-0062',true);
    INSERT INTO sisplan.solicitud_acceso(institucion_id,solicitante_emisor,solicitante_sujeto,
        objetivo_emisor,objetivo_sujeto,operacion,motivo)
    VALUES(sisplan.institucion_actual(),'https://idp.invalid','admin-0062',
        'https://idp.invalid','persona-0062','reactivar','Revisión de la asignación') RETURNING id INTO solicitud;
    PERFORM set_config('sisplan.sujeto','super-0062',true);
    UPDATE sisplan.solicitud_acceso SET estado='rechazada',decision_emisor='https://idp.invalid',
        decision_sujeto='super-0062',decidida_en=clock_timestamp()
      WHERE id=solicitud AND estado='pendiente';
    SELECT m.activa INTO v_activa FROM sisplan.membresia m
      WHERE m.institucion_id=sisplan.institucion_actual() AND m.sujeto='persona-0062';
    IF v_activa THEN RAISE EXCEPTION 'el rechazo modificó el acceso'; END IF;

    PERFORM set_config('sisplan.sujeto','admin-0062',true);
    INSERT INTO sisplan.solicitud_acceso(institucion_id,solicitante_emisor,solicitante_sujeto,
        objetivo_emisor,objetivo_sujeto,operacion,motivo)
    VALUES(sisplan.institucion_actual(),'https://idp.invalid','admin-0062',
        'https://idp.invalid','persona-0062','reactivar','Acceso autorizado') RETURNING id INTO solicitud;
    PERFORM set_config('sisplan.sujeto','super-0062',true);
    UPDATE sisplan.solicitud_acceso SET estado='aprobada',decision_emisor='https://idp.invalid',
        decision_sujeto='super-0062',decidida_en=clock_timestamp()
      WHERE id=solicitud AND estado='pendiente';
    UPDATE sisplan.membresia SET activa=true
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    GET DIAGNOSTICS filas=ROW_COUNT;
    IF filas<>1 THEN RAISE EXCEPTION 'la aprobación no reactivó la membresía'; END IF;
END $$;
ROLLBACK;
SELECT 'RF-0062 RLS: OK' AS resultado;
