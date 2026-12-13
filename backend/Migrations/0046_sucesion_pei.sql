CREATE TABLE sisplan.pei_sucesion (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 origen uuid NOT NULL UNIQUE, destino uuid NOT NULL UNIQUE, version_origen uuid NOT NULL, version_destino uuid NOT NULL,
 CHECK(origen <> destino), FOREIGN KEY(institucion_id,origen) REFERENCES sisplan.pei(institucion_id,id),
 FOREIGN KEY(institucion_id,destino) REFERENCES sisplan.pei(institucion_id,id),
 FOREIGN KEY(institucion_id,version_origen) REFERENCES sisplan.pei_version(institucion_id,id),
 FOREIGN KEY(institucion_id,version_destino) REFERENCES sisplan.pei_version(institucion_id,id), UNIQUE(institucion_id,id)
);
CREATE TABLE sisplan.pei_sucesion_decision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
 sucesion uuid NOT NULL, elemento uuid NOT NULL, tipo text NOT NULL CHECK(tipo IN ('eje','objetivo','indicador')),
 accion text NOT NULL CHECK(accion IN ('conservar','incorporar','ajustar','descartar')), nuevo uuid,
 CHECK((accion='descartar')=(nuevo IS NULL)), UNIQUE(sucesion,tipo,elemento),
 FOREIGN KEY(institucion_id,sucesion) REFERENCES sisplan.pei_sucesion(institucion_id,id),
 historico jsonb NOT NULL, decidida_en timestamptz NOT NULL DEFAULT clock_timestamp(),
 sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'), emisor text NOT NULL DEFAULT current_setting('sisplan.emisor')
);
DO $m$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['pei_sucesion','pei_sucesion_decision'] LOOP
 EXECUTE format('ALTER TABLE sisplan.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE sisplan.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY consultar ON sisplan.%I FOR SELECT TO sisplan_app USING(institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo(''pei'') IS NOT NULL)',t);
 EXECUTE format('CREATE POLICY formular ON sisplan.%I FOR INSERT TO sisplan_app WITH CHECK(institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo(''pei'') IN (''AnalistaPlanificacion'',''Planificador''))',t);
 EXECUTE format('GRANT SELECT, INSERT ON sisplan.%I TO sisplan_app',t);
 EXECUTE format('CREATE TRIGGER auditar AFTER INSERT ON sisplan.%I FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio()',t);
END LOOP; END $m$;
