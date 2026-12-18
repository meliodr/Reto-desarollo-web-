BEGIN;
INSERT INTO sisplan.institucion(id,nombre) VALUES
 ('00000000-0062-4000-8000-000000000001','RF-0062 prueba aislada');
INSERT INTO sisplan.dependencia(id,institucion_id,nombre) VALUES
 ('00000000-0062-4000-8000-000000000101','00000000-0062-4000-8000-000000000001','Tecnología');
INSERT INTO sisplan.directorio_laboral(institucion_id,emisor,sujeto,nombre,cargo,dependencia_id) VALUES
 ('00000000-0062-4000-8000-000000000001','https://idp.invalid','nueva-0062','Ana Cruz','Ingeniera',
  '00000000-0062-4000-8000-000000000101');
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
    SELECT activa INTO STRICT v_activa FROM sisplan.membresia
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    IF v_activa THEN RAISE EXCEPTION 'la aprobación no deshabilitó la membresía'; END IF;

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
    SELECT activa INTO STRICT v_activa FROM sisplan.membresia
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    IF NOT v_activa THEN RAISE EXCEPTION 'la aprobación no reactivó la membresía'; END IF;
    -- Una aprobación anterior no habilita una segunda escritura por separado.
    UPDATE sisplan.membresia SET activa=false
      WHERE institucion_id=sisplan.institucion_actual() AND sujeto='persona-0062';
    GET DIAGNOSTICS filas=ROW_COUNT;
    IF filas<>0 THEN RAISE EXCEPTION 'la decisión anterior se pudo reutilizar'; END IF;
    IF has_table_privilege(current_user,'sisplan.directorio_laboral','INSERT,UPDATE,DELETE,TRUNCATE') THEN
        RAISE EXCEPTION 'la aplicación puede escribir en la fuente laboral';
    END IF;
    PERFORM set_config('sisplan.sujeto','admin-0062',true);
    INSERT INTO sisplan.solicitud_acceso(solicitante_emisor,solicitante_sujeto,objetivo_emisor,objetivo_sujeto,
        operacion,motivo,rol,dependencia_id,permiso_pei,permiso_poa,solo_lectura,responsabilidad)
    VALUES('https://idp.invalid','admin-0062','https://idp.invalid','nueva-0062','asignar','Alta autorizada',
        'ResponsableArea','00000000-0062-4000-8000-000000000101',false,true,false,'Programar POA')
    RETURNING id INTO solicitud;
    PERFORM set_config('sisplan.sujeto','super-0062',true);
    UPDATE sisplan.solicitud_acceso SET estado='aprobada',decision_emisor='https://idp.invalid',
        decision_sujeto='super-0062',decidida_en=clock_timestamp() WHERE id=solicitud;
    PERFORM set_config('sisplan.sujeto','nueva-0062',true);
    IF sisplan.rol_modulo('pei') IS NOT NULL OR sisplan.rol_modulo('poa') IS DISTINCT FROM 'ResponsableArea' THEN
        RAISE EXCEPTION 'el alta no respetó los módulos del perfil';
    END IF;
    PERFORM set_config('sisplan.sujeto','admin-0062',true);
    INSERT INTO sisplan.solicitud_acceso(solicitante_emisor,solicitante_sujeto,objetivo_emisor,objetivo_sujeto,
        operacion,motivo,rol,permiso_pei,permiso_poa,solo_lectura,responsabilidad)
    VALUES('https://idp.invalid','admin-0062','https://idp.invalid','nueva-0062','modificar','Cambio de rol',
        'AnalistaPlanificacion',true,true,false,'Formular PEI y POA');
END $$;

-- Una baja de la fuente, posterior a la propuesta, debe invalidar tanto la
-- sesión existente como la aprobación pendiente sin borrar el historial.
RESET ROLE;
UPDATE sisplan.directorio_laboral SET activo=false WHERE sujeto='nueva-0062'
    AND institucion_id='00000000-0062-4000-8000-000000000001';
SET LOCAL ROLE sisplan_app;
DO $$
BEGIN
    PERFORM set_config('sisplan.sujeto','nueva-0062',true);
    IF EXISTS (SELECT FROM sisplan.membresias_actuales()) THEN
        RAISE EXCEPTION 'el vínculo laboral inactivo permitió iniciar sesión';
    END IF;
    PERFORM set_config('sisplan.sujeto','super-0062',true);
    BEGIN
        UPDATE sisplan.solicitud_acceso SET estado='aprobada',decision_emisor='https://idp.invalid',
            decision_sujeto='super-0062',decidida_en=clock_timestamp()
        WHERE objetivo_sujeto='nueva-0062' AND estado='pendiente';
        RAISE EXCEPTION 'el vínculo laboral inactivo permitió aprobar un cambio de perfil';
    EXCEPTION WHEN SQLSTATE 'P0066' THEN NULL;
    END;
    IF NOT EXISTS (SELECT FROM sisplan.membresia WHERE sujeto='nueva-0062' AND rol='ResponsableArea')
        OR NOT EXISTS (SELECT FROM sisplan.solicitud_acceso WHERE objetivo_sujeto='nueva-0062' AND estado='aprobada')
        OR NOT EXISTS (SELECT FROM sisplan.solicitud_acceso WHERE objetivo_sujeto='nueva-0062' AND estado='pendiente') THEN
        RAISE EXCEPTION 'la baja laboral eliminó la autoría o alteró el acceso registrado';
    END IF;
END $$;
ROLLBACK;
SELECT 'RF-005/006/007 RLS: OK' AS resultado;
