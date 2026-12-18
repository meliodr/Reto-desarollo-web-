-- RF-005/007. La fuente de personal es alimentada por el propietario de los
-- datos laborales. La cuenta de la aplicación solo puede consultar filas.
CREATE TABLE sisplan.directorio_laboral (
    institucion_id uuid NOT NULL REFERENCES sisplan.institucion(id),
    emisor text NOT NULL CHECK (length(btrim(emisor)) BETWEEN 1 AND 500),
    sujeto text NOT NULL CHECK (length(btrim(sujeto)) BETWEEN 1 AND 500),
    nombre text NOT NULL CHECK (btrim(nombre)<>''),
    cargo text NOT NULL CHECK (btrim(cargo)<>''),
    dependencia_id uuid NOT NULL,
    centro_costo text,
    nivel integer CHECK (nivel >= 0),
    encargado boolean NOT NULL DEFAULT false,
    activo boolean NOT NULL DEFAULT true,
    PRIMARY KEY (institucion_id,emisor,sujeto),
    FOREIGN KEY (institucion_id,dependencia_id) REFERENCES sisplan.dependencia(institucion_id,id)
);
ALTER TABLE sisplan.directorio_laboral ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.directorio_laboral FORCE ROW LEVEL SECURITY;
GRANT SELECT ON sisplan.directorio_laboral TO sisplan_app;
CREATE POLICY consultar_directorio ON sisplan.directorio_laboral FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND EXISTS (
        SELECT FROM sisplan.membresias_actuales() m
        WHERE m.institucion_id=directorio_laboral.institucion_id
          AND m.rol<>'Involucrado'
          AND (m.dependencia_id IS NULL OR m.dependencia_id=directorio_laboral.dependencia_id)));

ALTER TABLE sisplan.membresia
    ADD COLUMN desde_directorio boolean NOT NULL DEFAULT false,
    ADD COLUMN permiso_pei boolean NOT NULL DEFAULT true,
    ADD COLUMN permiso_poa boolean NOT NULL DEFAULT true,
    ADD COLUMN solo_lectura boolean NOT NULL DEFAULT false,
    ADD COLUMN responsabilidad text CHECK (length(btrim(responsabilidad)) BETWEEN 1 AND 500);

-- Las cuentas delegadas por el directorio requieren vínculo laboral vigente.
-- Las cuentas heredadas permanecen operativas mientras no haya una baja.
CREATE FUNCTION sisplan.vinculo_vigente(m sisplan.membresia)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT coalesce((
        SELECT l.activo AND d.activa FROM sisplan.directorio_laboral l
        JOIN sisplan.dependencia d ON d.institucion_id=l.institucion_id AND d.id=l.dependencia_id
        WHERE (l.institucion_id,l.emisor,l.sujeto)=(m.institucion_id,m.emisor,m.sujeto)
    ),NOT m.desde_directorio)
$$;
REVOKE ALL ON FUNCTION sisplan.vinculo_vigente(sisplan.membresia) FROM PUBLIC;

CREATE OR REPLACE FUNCTION sisplan.membresias_actuales()
RETURNS TABLE (institucion_id uuid, rol text, dependencia_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.institucion_id,m.rol,m.dependencia_id
    FROM sisplan.membresia m JOIN sisplan.institucion i ON i.id=m.institucion_id
    LEFT JOIN sisplan.dependencia d ON (d.institucion_id,d.id)=(m.institucion_id,m.dependencia_id)
    WHERE m.emisor=nullif(current_setting('sisplan.emisor',true),'')
      AND m.sujeto=nullif(current_setting('sisplan.sujeto',true),'')
      AND m.activa AND (m.rol='SuperAdministrador' OR sisplan.institucion_vigente(i))
      AND (m.dependencia_id IS NULL OR d.activa) AND sisplan.vinculo_vigente(m)
$$;
CREATE OR REPLACE FUNCTION sisplan.rol_modulo(modulo text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.rol FROM sisplan.membresias_actuales() m JOIN sisplan.institucion i ON i.id=m.institucion_id
    JOIN sisplan.membresia p ON p.institucion_id=m.institucion_id
      AND p.emisor=current_setting('sisplan.emisor',true) AND p.sujeto=current_setting('sisplan.sujeto',true)
    WHERE i.id=sisplan.institucion_actual()
      AND CASE modulo WHEN 'pei' THEN i.pei_habilitado AND p.permiso_pei
                      WHEN 'poa' THEN i.poa_habilitado AND p.permiso_poa ELSE false END
$$;

-- RF-019/020/062. Una consulta de selección entre unidades solo necesita
-- identidad, nombre y procedencia. Cargo y centro de costo quedan en el directorio.
CREATE FUNCTION sisplan.empleados_poa()
RETURNS TABLE (emisor text,sujeto text,nombre text,dependencia_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.emisor,m.sujeto,coalesce(l.nombre,m.sujeto),coalesce(l.dependencia_id,m.dependencia_id)
    FROM sisplan.membresia m LEFT JOIN sisplan.directorio_laboral l USING(institucion_id,emisor,sujeto)
    WHERE m.institucion_id=sisplan.institucion_actual() AND m.activa AND m.permiso_poa AND NOT m.solo_lectura
      AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion','DirectorArea')
      AND (m.rol='Involucrado' OR (m.rol='ResponsableArea'
        AND (sisplan.dependencia_actual() IS NULL OR m.dependencia_id=sisplan.dependencia_actual())))
      AND sisplan.vinculo_vigente(m)
      AND (m.dependencia_id IS NULL OR EXISTS (
          SELECT FROM sisplan.dependencia d WHERE d.id=m.dependencia_id AND d.institucion_id=m.institucion_id AND d.activa))
$$;
REVOKE ALL ON FUNCTION sisplan.empleados_poa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.empleados_poa() TO sisplan_app;

CREATE OR REPLACE FUNCTION sisplan.responsables_poa(area uuid)
RETURNS TABLE(emisor text, sujeto text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.emisor,m.sujeto FROM sisplan.membresia m
    JOIN sisplan.empleados_poa() e ON (e.emisor,e.sujeto)=(m.emisor,m.sujeto)
    WHERE m.institucion_id=sisplan.institucion_actual() AND m.dependencia_id=area AND m.rol='ResponsableArea'
      AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion')
    ORDER BY m.emisor,m.sujeto
$$;
CREATE OR REPLACE FUNCTION sisplan.involucrados_poa()
RETURNS TABLE(emisor text, sujeto text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.emisor,m.sujeto FROM sisplan.membresia m
    JOIN sisplan.empleados_poa() e ON (e.emisor,e.sujeto)=(m.emisor,m.sujeto)
    WHERE m.institucion_id=sisplan.institucion_actual() AND m.rol='Involucrado'
    ORDER BY m.emisor,m.sujeto
$$;
