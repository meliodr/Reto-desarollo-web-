-- RF-006. Antes de aprobar un alta, la persona existe únicamente en el
-- directorio. Las claves de autor y decisor siguen apuntando a membresías.
-- El nombre automático de esta clave se acorta al límite de PostgreSQL.
DO $$
DECLARE clave name;
BEGIN
    SELECT c.conname INTO STRICT clave FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
    WHERE c.conrelid='sisplan.solicitud_acceso'::regclass AND c.contype='f' AND a.attname='objetivo_emisor';
    EXECUTE format('ALTER TABLE sisplan.solicitud_acceso DROP CONSTRAINT %I',clave);
END $$;
ALTER TABLE sisplan.solicitud_acceso
    DROP CONSTRAINT solicitud_acceso_operacion_check,
    ADD COLUMN rol text,
    ADD COLUMN dependencia_id uuid,
    ADD COLUMN permiso_pei boolean,
    ADD COLUMN permiso_poa boolean,
    ADD COLUMN solo_lectura boolean,
    ADD COLUMN responsabilidad text,
    ADD COLUMN perfil_anterior jsonb,
    ADD FOREIGN KEY (institucion_id,dependencia_id) REFERENCES sisplan.dependencia(institucion_id,id),
    ADD CONSTRAINT solicitud_perfil_valido CHECK (
        (operacion IN ('deshabilitar','reactivar') AND rol IS NULL AND dependencia_id IS NULL
            AND permiso_pei IS NULL AND permiso_poa IS NULL AND solo_lectura IS NULL AND responsabilidad IS NULL)
        OR
        (operacion IN ('asignar','modificar') AND rol IS NOT NULL
            AND rol IN ('AdministradorInstitucional','DirectorPlanificacion','AnalistaPlanificacion',
                        'ResponsableArea','DirectorArea','Auditor','MaximaAutoridad','Involucrado')
            AND (rol IN ('ResponsableArea','DirectorArea'))=(dependencia_id IS NOT NULL)
            AND permiso_pei IS NOT NULL AND permiso_poa IS NOT NULL AND solo_lectura IS NOT NULL
            AND (permiso_pei OR permiso_poa OR rol='AdministradorInstitucional')
            AND (rol NOT IN ('ResponsableArea','DirectorArea','Involucrado') OR permiso_poa)
            AND (rol<>'Involucrado' OR NOT permiso_pei)
            AND (rol<>'Auditor' OR solo_lectura)
            AND responsabilidad IS NOT NULL AND length(btrim(responsabilidad)) BETWEEN 1 AND 500)
    );
CREATE INDEX solicitudes_decision ON sisplan.solicitud_acceso
    (institucion_id,(estado='pendiente') DESC,creada_en DESC,id DESC);

-- La aplicación ya no actualiza membresías directamente. La decisión y la
-- aplicación forman una operación indivisible. Un rechazo nunca toca el perfil.
DROP POLICY aprobacion_membresias ON sisplan.membresia;
DROP POLICY solicitar_acceso ON sisplan.solicitud_acceso;
CREATE POLICY solicitar_acceso ON sisplan.solicitud_acceso FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual()
    AND solicitante_emisor=current_setting('sisplan.emisor',true)
    AND solicitante_sujeto=current_setting('sisplan.sujeto',true)
    AND estado='pendiente' AND decision_emisor IS NULL AND decision_sujeto IS NULL AND decidida_en IS NULL
    AND sisplan.rol_institucional()='AdministradorInstitucional');
ALTER POLICY decidir_solicitud_acceso ON sisplan.solicitud_acceso WITH CHECK (
    institucion_id=sisplan.institucion_actual() AND estado IN ('aprobada','rechazada')
    AND decision_emisor=current_setting('sisplan.emisor',true)
    AND decision_sujeto=current_setting('sisplan.sujeto',true)
    AND (decision_emisor,decision_sujeto)<>(solicitante_emisor,solicitante_sujeto)
    AND (decision_emisor,decision_sujeto)<>(objetivo_emisor,objetivo_sujeto));

CREATE FUNCTION sisplan.tramitar_acceso() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    actual sisplan.membresia;
    hay_miembro boolean;
BEGIN
    IF NEW.institucion_id IS DISTINCT FROM sisplan.institucion_actual() OR
        sisplan.rol_institucional() IS DISTINCT FROM
            (CASE WHEN TG_OP='INSERT' THEN 'AdministradorInstitucional' ELSE 'SuperAdministrador' END) THEN
        RAISE EXCEPTION 'La operación excede el ámbito activo' USING ERRCODE='42501';
    END IF;
    IF TG_OP='UPDATE' AND NEW.estado='rechazada' THEN RETURN NEW; END IF;
    SELECT * INTO actual FROM sisplan.membresia
    WHERE (institucion_id,emisor,sujeto)=(NEW.institucion_id,NEW.objetivo_emisor,NEW.objetivo_sujeto)
    FOR UPDATE;
    hay_miembro := FOUND;
    IF (NEW.operacion='asignar')=hay_miembro OR actual.rol='SuperAdministrador'
        OR (NEW.operacion IN ('deshabilitar','modificar') AND NOT actual.activa)
        OR (NEW.operacion='reactivar' AND actual.activa)
        OR (NEW.operacion='reactivar' AND NOT sisplan.vinculo_vigente(actual))
        OR (NEW.operacion='asignar' AND NOT EXISTS (
            SELECT FROM sisplan.directorio_laboral l JOIN sisplan.dependencia d
              ON d.institucion_id=l.institucion_id AND d.id=l.dependencia_id
            WHERE (l.institucion_id,l.emisor,l.sujeto)=(NEW.institucion_id,NEW.objetivo_emisor,NEW.objetivo_sujeto)
              AND d.activa AND l.activo))
        OR (NEW.operacion='modificar' AND NOT sisplan.vinculo_vigente(actual))
        OR (NEW.dependencia_id IS NOT NULL AND NOT EXISTS (
            SELECT FROM sisplan.dependencia d
            WHERE d.institucion_id=NEW.institucion_id AND d.id=NEW.dependencia_id AND d.activa))
        OR (NEW.operacion='reactivar' AND actual.dependencia_id IS NOT NULL AND NOT EXISTS (
            SELECT FROM sisplan.dependencia d
            WHERE d.institucion_id=NEW.institucion_id AND d.id=actual.dependencia_id AND d.activa))
    THEN
        RAISE EXCEPTION 'La persona, su estado o el ámbito no admiten la operación' USING ERRCODE='P0066';
    END IF;
    IF TG_OP='INSERT' THEN
        NEW.perfil_anterior := CASE WHEN hay_miembro THEN to_jsonb(actual) END;
        RETURN NEW;
    END IF;
    IF OLD.estado<>'pendiente' OR NEW.estado<>'aprobada' OR
        (OLD.perfil_anterior IS NOT NULL AND OLD.perfil_anterior IS DISTINCT FROM to_jsonb(actual)) THEN
        RAISE EXCEPTION 'El perfil cambió desde la solicitud' USING ERRCODE='P0066';
    END IF;
    IF NEW.operacion='asignar' THEN
        INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol,dependencia_id,
            permiso_pei,permiso_poa,solo_lectura,responsabilidad,desde_directorio)
        VALUES(NEW.objetivo_emisor,NEW.objetivo_sujeto,NEW.institucion_id,NEW.rol,NEW.dependencia_id,
            NEW.permiso_pei,NEW.permiso_poa,NEW.solo_lectura,NEW.responsabilidad,true);
    ELSIF NEW.operacion='modificar' THEN
        UPDATE sisplan.membresia SET rol=NEW.rol,dependencia_id=NEW.dependencia_id,
            permiso_pei=NEW.permiso_pei,permiso_poa=NEW.permiso_poa,
            solo_lectura=NEW.solo_lectura,responsabilidad=NEW.responsabilidad
        WHERE (institucion_id,emisor,sujeto)=(NEW.institucion_id,NEW.objetivo_emisor,NEW.objetivo_sujeto);
    ELSE
        UPDATE sisplan.membresia SET activa=(NEW.operacion='reactivar')
        WHERE (institucion_id,emisor,sujeto)=(NEW.institucion_id,NEW.objetivo_emisor,NEW.objetivo_sujeto);
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sisplan.tramitar_acceso() FROM PUBLIC;
CREATE TRIGGER validar_perfil_acceso BEFORE INSERT ON sisplan.solicitud_acceso
    FOR EACH ROW EXECUTE FUNCTION sisplan.tramitar_acceso();
CREATE TRIGGER aplicar_perfil_acceso AFTER UPDATE OF estado ON sisplan.solicitud_acceso
    FOR EACH ROW EXECUTE FUNCTION sisplan.tramitar_acceso();
