CREATE TABLE sisplan.poa_archivo_evidencia (
 evidencia_id uuid PRIMARY KEY REFERENCES sisplan.poa_evidencia(id),
 contenido bytea NOT NULL CHECK(octet_length(contenido) BETWEEN 1 AND 5242880)
);
ALTER TABLE sisplan.poa_archivo_evidencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_archivo_evidencia FORCE ROW LEVEL SECURITY;
CREATE POLICY leer ON sisplan.poa_archivo_evidencia FOR SELECT TO sisplan_app USING(EXISTS(SELECT FROM sisplan.poa_evidencia v WHERE v.id=evidencia_id));
CREATE POLICY aportar ON sisplan.poa_archivo_evidencia FOR INSERT TO sisplan_app WITH CHECK(EXISTS(SELECT FROM sisplan.poa_evidencia v JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id WHERE v.id=evidencia_id AND v.autor_sujeto=current_setting('sisplan.sujeto') AND v.autor_emisor=current_setting('sisplan.emisor') AND sisplan.ventana_abierta(e.periodo,false) AND NOT EXISTS(SELECT FROM sisplan.poa_cierre c WHERE c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date)));
GRANT SELECT,INSERT ON sisplan.poa_archivo_evidencia TO sisplan_app;
