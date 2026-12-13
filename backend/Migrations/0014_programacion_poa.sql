ALTER TABLE sisplan.poa
    ADD COLUMN revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    DROP CONSTRAINT poa_estado_check,
    ADD CONSTRAINT poa_estado_check CHECK (estado IN (
        'borrador', 'formulacion', 'en_revision', 'observado', 'aprobado_area',
        'consolidado', 'aprobado', 'publicado', 'rechazado', 'en_ejecucion', 'cerrado'
    ));

CREATE TABLE sisplan.poa_producto (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 250),
    UNIQUE (institucion_id, poa_id, id),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id)
);

CREATE TABLE sisplan.poa_actividad (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 250),
    meta numeric(16,4) NOT NULL CHECK (meta >= 0),
    unidad text NOT NULL,
    responsable_emisor text NOT NULL,
    responsable_sujeto text NOT NULL,
    fecha_inicio date NOT NULL,
    fecha_fin date NOT NULL CHECK (fecha_fin >= fecha_inicio),
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id),
    FOREIGN KEY (institucion_id, unidad) REFERENCES sisplan.unidad_medida(institucion_id, codigo),
    FOREIGN KEY (responsable_emisor, responsable_sujeto, institucion_id)
        REFERENCES sisplan.membresia(emisor, sujeto, institucion_id)
);

CREATE TABLE sisplan.poa_transicion (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    revision bigint NOT NULL,
    accion text NOT NULL,
    estado_anterior text NOT NULL,
    estado_nuevo text NOT NULL,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    motivo text,
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (institucion_id, poa_id, revision),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id)
);

CREATE INDEX poa_actividad_por_plan ON sisplan.poa_actividad(poa_id, producto_id);

-- El director de área y la autoridad necesitan actualizar el estado de los POA que pueden consultar.
CREATE POLICY transicion_poa ON sisplan.poa FOR UPDATE TO sisplan_app USING (
    institucion_id = (SELECT sisplan.institucion_actual()) AND (
        (SELECT sisplan.rol_modulo('poa')) = 'MaximaAutoridad'
        OR ((SELECT sisplan.rol_modulo('poa')) = 'DirectorArea' AND dependencia_id = (SELECT sisplan.dependencia_actual()))
    )
) WITH CHECK (
    institucion_id = (SELECT sisplan.institucion_actual()) AND (
        (SELECT sisplan.rol_modulo('poa')) = 'MaximaAutoridad'
        OR ((SELECT sisplan.rol_modulo('poa')) = 'DirectorArea' AND dependencia_id = (SELECT sisplan.dependencia_actual()))
    )
);

DO $$
DECLARE
    tabla text;
    lectura text;
    alta text;
BEGIN
    FOREACH tabla IN ARRAY ARRAY['poa_producto', 'poa_actividad', 'poa_transicion'] LOOP
        lectura := format('institucion_id=(SELECT sisplan.institucion_actual()) AND EXISTS (
            SELECT FROM sisplan.poa p WHERE p.id=%I.poa_id AND p.institucion_id=%I.institucion_id
        )', tabla, tabla);
        alta := CASE WHEN tabla='poa_transicion' THEN
            'CASE (SELECT sisplan.rol_modulo(''poa''))
                WHEN ''AnalistaPlanificacion'' THEN accion = ''enviar''
                WHEN ''Planificador'' THEN accion = ''enviar''
                WHEN ''ResponsableArea'' THEN accion = ''enviar''
                WHEN ''DirectorArea'' THEN accion IN (''aprobar_area'', ''devolver'', ''rechazar'')
                WHEN ''DirectorPlanificacion'' THEN accion IN (''enviar'', ''consolidar'', ''devolver'', ''publicar'')
                WHEN ''MaximaAutoridad'' THEN accion IN (''aprobar'', ''devolver'', ''rechazar'')
                ELSE false END AND emisor=current_setting(''sisplan.emisor'',true)
                AND sujeto=current_setting(''sisplan.sujeto'',true)'
            ELSE '(SELECT sisplan.rol_modulo(''poa'')) IN (''AnalistaPlanificacion'', ''Planificador'', ''ResponsableArea'', ''DirectorPlanificacion'')' END;
        EXECUTE format('ALTER TABLE sisplan.%I ENABLE ROW LEVEL SECURITY', tabla);
        EXECUTE format('ALTER TABLE sisplan.%I FORCE ROW LEVEL SECURITY', tabla);
        EXECUTE format('CREATE POLICY lectura ON sisplan.%I FOR SELECT TO sisplan_app USING (%s)', tabla, lectura);
        EXECUTE format('CREATE POLICY alta ON sisplan.%I FOR INSERT TO sisplan_app WITH CHECK ((%s) AND (%s))', tabla, lectura, alta);
        EXECUTE format('GRANT SELECT, INSERT ON sisplan.%I TO sisplan_app', tabla);
        IF tabla <> 'poa_transicion' THEN
            EXECUTE format('CREATE POLICY cambio ON sisplan.%I FOR UPDATE TO sisplan_app USING ((%s) AND (%s)) WITH CHECK ((%s) AND (%s))',
                tabla, lectura, alta, lectura, alta);
            EXECUTE format('GRANT UPDATE ON sisplan.%I TO sisplan_app', tabla);
        END IF;
        EXECUTE format('CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.%I FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio()', tabla);
    END LOOP;
END $$;

-- La tabla de membresías no se entrega al cliente. Solo se enumeran responsables activos de un área accesible.
CREATE FUNCTION sisplan.responsables_poa(area uuid)
RETURNS TABLE(emisor text, sujeto text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT m.emisor, m.sujeto
    FROM sisplan.membresia m
    JOIN sisplan.dependencia d ON d.institucion_id=m.institucion_id AND d.id=m.dependencia_id
    WHERE d.id=area AND d.institucion_id=sisplan.institucion_actual()
      AND sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorPlanificacion')
      AND (sisplan.dependencia_actual() IS NULL OR d.id=sisplan.dependencia_actual())
      AND m.rol='ResponsableArea' AND m.activa AND d.activa
    ORDER BY m.emisor, m.sujeto
$$;
REVOKE ALL ON FUNCTION sisplan.responsables_poa(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.responsables_poa(uuid) TO sisplan_app;
