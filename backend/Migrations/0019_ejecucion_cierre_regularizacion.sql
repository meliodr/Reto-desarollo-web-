CREATE TABLE sisplan.poa_ejecucion (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    actividad_id uuid NOT NULL,
    periodo date NOT NULL,
    valor numeric(16,4) NOT NULL CHECK (valor >= 0),
    resultado text NOT NULL CHECK (char_length(btrim(resultado)) BETWEEN 1 AND 2000),
    desviacion text,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (institucion_id, id),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id),
    FOREIGN KEY (actividad_id) REFERENCES sisplan.poa_actividad(id)
);
CREATE UNIQUE INDEX poa_ejecucion_actividad_periodo ON sisplan.poa_ejecucion(actividad_id, periodo);

CREATE TABLE sisplan.poa_evidencia (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    ejecucion_id uuid NOT NULL REFERENCES sisplan.poa_ejecucion(id),
    version integer NOT NULL CHECK (version > 0),
    tipo text NOT NULL CHECK (tipo IN ('pdf','excel','imagen','acta','contrato','url')),
    referencia text NOT NULL CHECK (char_length(btrim(referencia)) BETWEEN 1 AND 2048),
    autor_emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    autor_sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    estado text NOT NULL DEFAULT 'presentada' CHECK (estado IN ('presentada','observada','validada')),
    observacion text,
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (institucion_id, id),
    UNIQUE (ejecucion_id, version),
    FOREIGN KEY (institucion_id, ejecucion_id) REFERENCES sisplan.poa_ejecucion(institucion_id, id)
);

CREATE TABLE sisplan.poa_evidencia_revision (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    evidencia_id uuid NOT NULL,
    estado text NOT NULL CHECK (estado IN ('observada','validada')),
    observacion text,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (institucion_id, evidencia_id) REFERENCES sisplan.poa_evidencia(institucion_id, id)
);

CREATE TABLE sisplan.poa_cierre (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    periodo date NOT NULL,
    resultado jsonb NOT NULL,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (poa_id, periodo),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id)
);

CREATE TABLE sisplan.poa_regularizacion (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    cierre_id uuid NOT NULL REFERENCES sisplan.poa_cierre(id),
    evidencia_id uuid NOT NULL REFERENCES sisplan.poa_evidencia(id),
    periodo_resolucion date NOT NULL,
    decision text NOT NULL CHECK (decision IN ('validada','rechazada')),
    motivo text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 1 AND 1000),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (cierre_id, evidencia_id)
);

DO $$
DECLARE tabla text; alcance text; actor text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['poa_ejecucion','poa_evidencia','poa_evidencia_revision','poa_cierre','poa_regularizacion'] LOOP
    actor := CASE
      WHEN tabla='poa_evidencia' THEN 'autor_emisor=current_setting(''sisplan.emisor'',true) AND autor_sujeto=current_setting(''sisplan.sujeto'',true)'
      WHEN tabla='poa_evidencia_revision' THEN 'emisor=current_setting(''sisplan.emisor'',true) AND sujeto=current_setting(''sisplan.sujeto'',true) AND (SELECT sisplan.rol_modulo(''poa'')) IN (''DirectorArea'',''DirectorPlanificacion'')'
      ELSE 'emisor=current_setting(''sisplan.emisor'',true) AND sujeto=current_setting(''sisplan.sujeto'',true)' END;
    alcance := CASE tabla
      WHEN 'poa_ejecucion' THEN 'EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_id AND p.institucion_id=(SELECT sisplan.institucion_actual()))'
      WHEN 'poa_evidencia' THEN 'EXISTS (SELECT FROM sisplan.poa_ejecucion e JOIN sisplan.poa p ON p.id=e.poa_id WHERE e.id=ejecucion_id AND e.institucion_id=(SELECT sisplan.institucion_actual()))'
      WHEN 'poa_evidencia_revision' THEN 'EXISTS (SELECT FROM sisplan.poa_evidencia v JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id JOIN sisplan.poa p ON p.id=e.poa_id WHERE v.id=evidencia_id AND v.institucion_id=(SELECT sisplan.institucion_actual()))'
      WHEN 'poa_cierre' THEN 'EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_id AND p.institucion_id=(SELECT sisplan.institucion_actual()))'
      ELSE 'EXISTS (SELECT FROM sisplan.poa_cierre c JOIN sisplan.poa p ON p.id=c.poa_id WHERE c.id=cierre_id AND c.institucion_id=(SELECT sisplan.institucion_actual()))'
    END;
    EXECUTE format('ALTER TABLE sisplan.%I ENABLE ROW LEVEL SECURITY', tabla);
    EXECUTE format('ALTER TABLE sisplan.%I FORCE ROW LEVEL SECURITY', tabla);
    EXECUTE format('CREATE POLICY acceso_institucional ON sisplan.%I FOR SELECT TO sisplan_app USING (institucion_id=(SELECT sisplan.institucion_actual()) AND (%s))', tabla, alcance);
    EXECUTE format('CREATE POLICY alta_institucional ON sisplan.%I FOR INSERT TO sisplan_app WITH CHECK (institucion_id=(SELECT sisplan.institucion_actual()) AND (%s) AND (%s))', tabla, actor, alcance);
    EXECUTE format('GRANT SELECT, INSERT ON sisplan.%I TO sisplan_app', tabla);
  END LOOP;
END $$;

CREATE TRIGGER auditar_ejecucion AFTER INSERT ON sisplan.poa_ejecucion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_evidencia AFTER INSERT ON sisplan.poa_evidencia FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_revision_evidencia AFTER INSERT ON sisplan.poa_evidencia_revision FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_cierre AFTER INSERT ON sisplan.poa_cierre FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
CREATE TRIGGER auditar_regularizacion AFTER INSERT ON sisplan.poa_regularizacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();
