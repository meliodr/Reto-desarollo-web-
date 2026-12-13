CREATE TABLE sisplan.poa_producto_flujo (
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    id uuid GENERATED ALWAYS AS (producto_id) STORED,
    motivo text,
    estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','en_revision_area','en_revision_tecnica','observado','rechazado','aprobado_tecnico')),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    PRIMARY KEY (institucion_id, poa_id, producto_id),
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id)
);

CREATE TABLE sisplan.poa_producto_version (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    numero integer NOT NULL CHECK (numero > 0),
    contenido jsonb NOT NULL,
    aprobada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    UNIQUE (institucion_id, poa_id, producto_id, numero),
    UNIQUE (institucion_id, producto_id, id),
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id)
);

CREATE TABLE sisplan.poa_composicion_area (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    dependencia_id uuid NOT NULL,
    estado text NOT NULL CHECK (estado IN ('pendiente','aprobada','observada','rechazada','publicada')),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    decision text,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id),
    UNIQUE (institucion_id, id),
    FOREIGN KEY (institucion_id, dependencia_id) REFERENCES sisplan.dependencia(institucion_id, id)
);
CREATE TABLE sisplan.poa_composicion_producto (
    institucion_id uuid NOT NULL,
    composicion_id uuid NOT NULL,
    FOREIGN KEY (institucion_id, composicion_id) REFERENCES sisplan.poa_composicion_area(institucion_id,id),
    producto_id uuid NOT NULL,
    version_id uuid NOT NULL,
    PRIMARY KEY (institucion_id, composicion_id, producto_id),
    FOREIGN KEY (institucion_id, producto_id, version_id) REFERENCES sisplan.poa_producto_version(institucion_id, producto_id, id)
);
CREATE TABLE sisplan.poa_version_oficial (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    numero integer NOT NULL CHECK (numero > 0),
    composiciones uuid[] NOT NULL,
    publicada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    UNIQUE (institucion_id, poa_id, numero),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id)
);

DO $$
DECLARE tabla text;
BEGIN
    FOREACH tabla IN ARRAY ARRAY['poa_producto_flujo','poa_producto_version','poa_composicion_area','poa_composicion_producto','poa_version_oficial'] LOOP
        EXECUTE format('ALTER TABLE sisplan.%I ENABLE ROW LEVEL SECURITY', tabla);
        EXECUTE format('ALTER TABLE sisplan.%I FORCE ROW LEVEL SECURITY', tabla);
        EXECUTE format('CREATE POLICY tenant_read ON sisplan.%I FOR SELECT TO sisplan_app USING (institucion_id=(SELECT sisplan.institucion_actual()))', tabla);
        EXECUTE format('GRANT SELECT, INSERT ON sisplan.%I TO sisplan_app', tabla);
    END LOOP;
    FOREACH tabla IN ARRAY ARRAY['poa_producto_flujo','poa_producto_version','poa_composicion_area','poa_version_oficial'] LOOP
        EXECUTE format('CREATE POLICY alcance_poa ON sisplan.%I AS RESTRICTIVE TO sisplan_app USING (EXISTS (SELECT FROM sisplan.poa p WHERE p.id=%I.poa_id AND p.institucion_id=%I.institucion_id))', tabla, tabla, tabla);
    END LOOP;
    CREATE POLICY alcance_composicion ON sisplan.poa_composicion_producto AS RESTRICTIVE TO sisplan_app USING (EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.id=composicion_id AND c.institucion_id=poa_composicion_producto.institucion_id));
    GRANT SELECT, UPDATE ON sisplan.poa_producto_flujo TO sisplan_app;
    GRANT SELECT, UPDATE ON sisplan.poa_composicion_area TO sisplan_app;
END $$;

CREATE POLICY product_flow_write ON sisplan.poa_producto_flujo FOR ALL TO sisplan_app
USING (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorArea','DirectorPlanificacion'))
WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa')) IN ('AnalistaPlanificacion','Planificador','ResponsableArea','DirectorArea','DirectorPlanificacion'));
CREATE POLICY composition_write ON sisplan.poa_composicion_area FOR ALL TO sisplan_app
USING (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa')) IN ('DirectorPlanificacion','MaximaAutoridad'))
WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa')) IN ('DirectorPlanificacion','MaximaAutoridad'));

CREATE POLICY official_version_write ON sisplan.poa_version_oficial FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa'))='DirectorPlanificacion');
CREATE POLICY product_version_write ON sisplan.poa_producto_version FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa')) IN ('DirectorPlanificacion','AnalistaPlanificacion'));
CREATE POLICY composition_products_write ON sisplan.poa_composicion_producto FOR INSERT TO sisplan_app
WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (SELECT sisplan.rol_modulo('poa'))='DirectorPlanificacion');
CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.poa_producto_flujo FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_cambios AFTER INSERT ON sisplan.poa_producto_version FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_cambios AFTER INSERT OR UPDATE ON sisplan.poa_composicion_area FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE POLICY autorizar_composicion_area ON sisplan.poa_transicion FOR INSERT TO sisplan_app
WITH CHECK (accion='aprobar_area' AND estado_anterior='en_revision' AND estado_nuevo='aprobado_area'
    AND institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa')='MaximaAutoridad'
    AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
    AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_transicion.poa_id AND p.institucion_id=poa_transicion.institucion_id));
CREATE TRIGGER auditar_cambios AFTER INSERT ON sisplan.poa_version_oficial FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
