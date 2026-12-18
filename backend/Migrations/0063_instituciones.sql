-- RF-004. La fuente pertenece al directorio externo. El login de la API
-- únicamente recibe las instituciones elegibles, nunca administra la fuente.
CREATE TABLE sisplan.fuente_institucion (
    id uuid PRIMARY KEY,
    nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 250),
    administrador_emisor text NOT NULL CHECK (btrim(administrador_emisor)<>''),
    administrador_sujeto text NOT NULL CHECK (btrim(administrador_sujeto)<>''),
    activa boolean NOT NULL DEFAULT true
);
REVOKE ALL ON sisplan.fuente_institucion FROM PUBLIC, sisplan_app;

-- Las instituciones históricas conservan la habilitación original, sin fecha límite.
ALTER TABLE sisplan.institucion
    ADD COLUMN suscripcion_desde date,
    ADD COLUMN suscripcion_hasta date,
    ADD COLUMN suscripcion_suspendida boolean NOT NULL DEFAULT false,
    ADD COLUMN zona text NOT NULL DEFAULT 'UTC',
    ADD COLUMN revision bigint NOT NULL DEFAULT 1,
    ADD COLUMN motivo text,
    ADD CONSTRAINT suscripcion_ordenada CHECK (suscripcion_desde <= suscripcion_hasta);

CREATE FUNCTION sisplan.institucion_vigente(i sisplan.institucion) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT i.activa AND NOT i.suscripcion_suspendida
       AND (i.suscripcion_desde IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE i.zona)::date >= i.suscripcion_desde)
       AND (i.suscripcion_hasta IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE i.zona)::date <= i.suscripcion_hasta)
$$;

-- Solo la función administrativa superior puede renovar una institución vencida.
CREATE OR REPLACE FUNCTION sisplan.membresias_actuales()
RETURNS TABLE (institucion_id uuid, rol text, dependencia_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.institucion_id,m.rol,m.dependencia_id
    FROM sisplan.membresia m JOIN sisplan.institucion i ON i.id=m.institucion_id
    LEFT JOIN sisplan.dependencia d ON (d.institucion_id,d.id)=(m.institucion_id,m.dependencia_id)
    WHERE m.emisor=nullif(current_setting('sisplan.emisor',true),'')
      AND m.sujeto=nullif(current_setting('sisplan.sujeto',true),'')
      AND m.activa AND (m.rol='SuperAdministrador' OR sisplan.institucion_vigente(i))
      AND (m.dependencia_id IS NULL OR d.activa)
$$;

CREATE FUNCTION sisplan.rol_institucional() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT rol FROM sisplan.membresias_actuales() WHERE institucion_id=sisplan.institucion_actual()
$$;

CREATE FUNCTION sisplan.instituciones_disponibles() RETURNS TABLE(id uuid,nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT f.id,f.nombre FROM sisplan.fuente_institucion f
    WHERE sisplan.rol_institucional()='SuperAdministrador' AND f.activa
      AND (f.administrador_emisor,f.administrador_sujeto) <>
          (current_setting('sisplan.emisor',true),current_setting('sisplan.sujeto',true))
      AND NOT EXISTS (SELECT FROM sisplan.institucion i WHERE i.id=f.id)
    ORDER BY f.nombre,f.id
$$;

-- Una sola operación crea la institución y ambas membresías de arranque, o
-- actualiza la institución activa si la revisión que leyó el usuario sigue vigente.
CREATE FUNCTION sisplan.configurar_institucion(destino uuid, base bigint, habilitar boolean, pei boolean, poa boolean,
    inicio date, fin date, suspender boolean, zona_horaria text, justificacion text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    fuente sisplan.fuente_institucion;
    nueva bigint;
BEGIN
    IF sisplan.rol_institucional() IS DISTINCT FROM 'SuperAdministrador'
       OR (base<>0 AND destino IS DISTINCT FROM sisplan.institucion_actual()) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la institución' USING ERRCODE='42501';
    END IF;
    IF coalesce(length(btrim(justificacion)),0) NOT BETWEEN 1 AND 1000 OR inicio>fin
       OR NOT EXISTS(SELECT FROM pg_timezone_names WHERE name=zona_horaria) THEN
        RAISE EXCEPTION 'Parámetros institucionales inválidos' USING ERRCODE='22023';
    END IF;
    IF base=0 THEN
        SELECT * INTO fuente FROM sisplan.fuente_institucion f
        WHERE f.id=destino AND f.activa
          AND (f.administrador_emisor,f.administrador_sujeto) <>
              (current_setting('sisplan.emisor'),current_setting('sisplan.sujeto')) FOR SHARE;
        IF NOT FOUND THEN RETURN NULL; END IF;
        INSERT INTO sisplan.institucion (id,nombre,activa,pei_habilitado,poa_habilitado,
            suscripcion_desde,suscripcion_hasta,suscripcion_suspendida,zona,motivo)
        VALUES (destino,fuente.nombre,habilitar,pei,poa,inicio,fin,suspender,zona_horaria,justificacion)
        ON CONFLICT DO NOTHING RETURNING revision INTO nueva;
        IF NOT FOUND THEN RETURN NULL; END IF;
        INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
        VALUES (current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'),destino,'SuperAdministrador'),
               (fuente.administrador_emisor,fuente.administrador_sujeto,destino,'AdministradorInstitucional');
    ELSE
        UPDATE sisplan.institucion SET activa=habilitar,pei_habilitado=pei,poa_habilitado=poa,
            suscripcion_desde=inicio,suscripcion_hasta=fin,suscripcion_suspendida=suspender,zona=zona_horaria,
            revision=revision+1,motivo=justificacion
        WHERE id=destino AND revision=base RETURNING revision INTO nueva;
    END IF;
    RETURN nueva;
END $$;
REVOKE ALL ON FUNCTION sisplan.instituciones_disponibles(), sisplan.configurar_institucion FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.instituciones_disponibles(), sisplan.configurar_institucion TO sisplan_app;
