ALTER TABLE sisplan.poa ADD COLUMN formulacion_multi_area boolean NOT NULL DEFAULT false;

-- La dependencia original sigue siendo el área inicial. Este registro añade otras áreas
-- al mismo expediente, sin cambiar la clave anual ni duplicar el POA.
CREATE TABLE sisplan.poa_area_formulacion (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    dependencia_id uuid NOT NULL,
    UNIQUE (institucion_id, poa_id, dependencia_id),
    FOREIGN KEY (institucion_id, poa_id) REFERENCES sisplan.poa(institucion_id, id),
    FOREIGN KEY (institucion_id, dependencia_id) REFERENCES sisplan.dependencia(institucion_id, id)
);
ALTER TABLE sisplan.poa_area_formulacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_area_formulacion FORCE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.poa_area_formulacion FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IS NOT NULL
    AND (sisplan.dependencia_actual() IS NULL OR dependencia_id=sisplan.dependencia_actual()));
CREATE POLICY alta ON sisplan.poa_area_formulacion FOR INSERT TO sisplan_app WITH CHECK (
    institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') IN ('DirectorPlanificacion','AnalistaPlanificacion','Planificador')
    AND EXISTS (SELECT FROM sisplan.dependencia d WHERE d.id=dependencia_id AND d.activa));
GRANT SELECT, INSERT ON sisplan.poa_area_formulacion TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.poa_area_formulacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

ALTER POLICY lectura ON sisplan.poa USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IS NOT NULL AND (
        sisplan.dependencia_actual() IS NULL OR dependencia_id=sisplan.dependencia_actual()
        OR EXISTS (SELECT FROM sisplan.poa_area_formulacion a WHERE a.poa_id=poa.id
            AND a.institucion_id=poa.institucion_id AND a.dependencia_id=sisplan.dependencia_actual())));
CREATE POLICY trabajo_area_inscrita ON sisplan.poa FOR UPDATE TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_modulo('poa') IN ('ResponsableArea','DirectorArea')
    AND EXISTS (SELECT FROM sisplan.poa_area_formulacion a WHERE a.poa_id=poa.id
        AND a.institucion_id=poa.institucion_id AND a.dependencia_id=sisplan.dependencia_actual()));

-- El acceso a la cabecera nunca habilita el acceso a los productos de otra área.
DO $$
DECLARE tabla text;
BEGIN
    FOREACH tabla IN ARRAY ARRAY['poa_actividad','poa_producto_flujo','poa_producto_version','poa_alineacion',
        'poa_modificacion','poa_descarte','poa_participacion_cambio'] LOOP
        EXECUTE format('CREATE POLICY area_del_producto ON sisplan.%I AS RESTRICTIVE TO sisplan_app USING (
            sisplan.dependencia_actual() IS NULL OR EXISTS (SELECT FROM sisplan.poa_producto p
                WHERE (p.institucion_id,p.poa_id,p.id)=(%I.institucion_id,%I.poa_id,%I.producto_id)))',
            tabla, tabla, tabla, tabla);
    END LOOP;
END $$;
CREATE POLICY area_de_la_actividad ON sisplan.poa_participacion_propuesta AS RESTRICTIVE TO sisplan_app USING (
    sisplan.dependencia_actual() IS NULL OR EXISTS (SELECT FROM sisplan.poa_actividad a
        WHERE (a.institucion_id,a.poa_id,a.id)=(poa_participacion_propuesta.institucion_id,poa_participacion_propuesta.poa_id,poa_participacion_propuesta.actividad_id)));
CREATE POLICY area_de_la_composicion ON sisplan.poa_composicion_area AS RESTRICTIVE TO sisplan_app
    USING (sisplan.dependencia_actual() IS NULL OR dependencia_id=sisplan.dependencia_actual());
CREATE POLICY alcance_revision_excel ON sisplan.poa_importacion AS RESTRICTIVE TO sisplan_app USING (
    sisplan.dependencia_actual() IS NULL OR EXISTS (SELECT FROM sisplan.poa p WHERE p.id=poa_importacion.poa_id
        AND p.institucion_id=poa_importacion.institucion_id AND p.dependencia_id=sisplan.dependencia_actual()));
