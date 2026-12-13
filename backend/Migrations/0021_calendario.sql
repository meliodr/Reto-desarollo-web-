CREATE TABLE sisplan.calendario_trimestral (
    id uuid PRIMARY KEY,
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual() REFERENCES sisplan.institucion(id),
    periodo date NOT NULL CHECK (extract(day from periodo)=1 AND extract(month from periodo) IN (1,4,7,10)),
    zona text NOT NULL,
    feriados date[] NOT NULL,
    apertura date NOT NULL,
    inicio_cierre date NOT NULL,
    limite_entrega timestamptz NOT NULL,
    inicio_solicitudes timestamptz NOT NULL,
    limite_solicitudes timestamptz NOT NULL CHECK (inicio_solicitudes<=limite_solicitudes),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(institucion_id,id,periodo)
);
CREATE TABLE sisplan.calendario_aprobado (
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    periodo date NOT NULL,
    calendario_id uuid NOT NULL,
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(institucion_id,periodo),
    FOREIGN KEY(institucion_id,calendario_id,periodo) REFERENCES sisplan.calendario_trimestral(institucion_id,id,periodo)
);
DO $$ DECLARE t text; rol text; BEGIN
 FOREACH t IN ARRAY ARRAY['calendario_trimestral','calendario_aprobado'] LOOP
  rol:=CASE t WHEN 'calendario_trimestral' THEN 'AdministradorInstitucional' ELSE 'SuperAdministrador' END;
  EXECUTE format('ALTER TABLE sisplan.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE sisplan.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY leer ON sisplan.%I FOR SELECT TO sisplan_app USING (institucion_id=sisplan.institucion_actual())',t);
  EXECUTE format('CREATE POLICY alta ON sisplan.%I FOR INSERT TO sisplan_app WITH CHECK (institucion_id=sisplan.institucion_actual() AND EXISTS(SELECT FROM sisplan.membresias_actuales() m WHERE m.institucion_id=sisplan.institucion_actual() AND m.rol=%L) AND emisor=current_setting(''sisplan.emisor'') AND sujeto=current_setting(''sisplan.sujeto''))',t,rol);
  EXECUTE format('GRANT SELECT,INSERT ON sisplan.%I TO sisplan_app',t);
  EXECUTE format('CREATE TRIGGER auditar AFTER INSERT ON sisplan.%I FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio()',t);
 END LOOP;
END $$;
CREATE FUNCTION sisplan.ventana_abierta(fecha date, solicitud boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM sisplan.calendario_aprobado a JOIN sisplan.calendario_trimestral c ON c.id=a.calendario_id
 WHERE a.institucion_id=sisplan.institucion_actual() AND a.periodo=date_trunc('quarter',fecha::timestamp)::date
 AND statement_timestamp() BETWEEN CASE WHEN solicitud THEN c.inicio_solicitudes ELSE c.apertura::timestamp AT TIME ZONE c.zona END AND CASE WHEN solicitud THEN c.limite_solicitudes ELSE c.limite_entrega END);
$$;
