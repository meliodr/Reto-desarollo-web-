-- RF-034/RF-035/RF-036: alineación de cada producto del POA con un eje y, si procede, un objetivo de la versión
-- del PEI vinculada. Decisión del equipo (14-dic-2026): el producto conserva el eje que declara (la carga Excel lo
-- completa); el sistema señala los hallazgos y sugiere correspondencias sin asignarlas; Analista o Director de
-- Planificación resuelven con constancia. La alineación no crea una versión oficial nueva del POA.

ALTER TABLE sisplan.poa_producto ADD COLUMN eje_declarado text
    CHECK (eje_declarado IS NULL OR char_length(btrim(eje_declarado)) BETWEEN 1 AND 250);

CREATE TABLE sisplan.poa_alineacion (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL DEFAULT sisplan.institucion_actual(),
    poa_id uuid NOT NULL,
    producto_id uuid NOT NULL,
    pei_version_id uuid NOT NULL,
    tipo text NOT NULL CHECK (tipo IN ('vinculo', 'resolucion')),
    eje_id uuid,
    objetivo_id uuid,
    eje_declarado text,
    resolucion text CHECK (resolucion IN ('equivalencia_confirmada', 'corregido', 'incompatible', 'sin_correspondencia', 'inaplicable')),
    hallazgos jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(hallazgos) = 'array'),
    motivo text CHECK (motivo IS NULL OR char_length(btrim(motivo)) BETWEEN 1 AND 1000),
    emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((tipo = 'resolucion') = (resolucion IS NOT NULL)),
    CHECK (tipo = 'vinculo' OR motivo IS NOT NULL),
    CHECK (tipo = 'resolucion' OR eje_id IS NOT NULL),
    CHECK (resolucion IS DISTINCT FROM 'corregido' OR eje_id IS NOT NULL),
    -- Las referencias de otra institución no se pueden usar (RF-035).
    FOREIGN KEY (institucion_id, poa_id, producto_id) REFERENCES sisplan.poa_producto(institucion_id, poa_id, id),
    FOREIGN KEY (institucion_id, pei_version_id) REFERENCES sisplan.pei_version(institucion_id, id),
    FOREIGN KEY (institucion_id, eje_id) REFERENCES sisplan.eje(institucion_id, id),
    FOREIGN KEY (institucion_id, objetivo_id) REFERENCES sisplan.objetivo(institucion_id, id)
);
CREATE INDEX poa_alineacion_por_producto ON sisplan.poa_alineacion(producto_id, registrada_en DESC, id);

ALTER TABLE sisplan.poa_alineacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.poa_alineacion FORCE ROW LEVEL SECURITY;
CREATE POLICY alcance ON sisplan.poa_alineacion AS RESTRICTIVE TO sisplan_app USING (
    institucion_id = sisplan.institucion_actual() AND EXISTS (SELECT FROM sisplan.poa p WHERE p.id = poa_id));
CREATE POLICY lectura ON sisplan.poa_alineacion FOR SELECT TO sisplan_app USING (sisplan.rol_modulo('poa') <> 'Involucrado');
-- Relacionan el responsable y Planificación (RF-034); resuelve la compatibilidad solo Planificación (RF-036).
CREATE POLICY alta ON sisplan.poa_alineacion FOR INSERT TO sisplan_app WITH CHECK (
    emisor = current_setting('sisplan.emisor') AND sujeto = current_setting('sisplan.sujeto')
    AND CASE tipo
        WHEN 'vinculo' THEN sisplan.rol_modulo('poa') IN ('ResponsableArea', 'AnalistaPlanificacion', 'Planificador', 'DirectorPlanificacion')
        ELSE sisplan.rol_modulo('poa') IN ('AnalistaPlanificacion', 'Planificador', 'DirectorPlanificacion') END);
GRANT SELECT, INSERT ON sisplan.poa_alineacion TO sisplan_app;
CREATE TRIGGER auditar AFTER INSERT ON sisplan.poa_alineacion FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

-- Denominación normalizada de un eje: sin acentos, mayúsculas, numeración ni palabras vacías.
CREATE FUNCTION sisplan.palabras_eje(texto text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(array_agg(DISTINCT w ORDER BY w), '{}')
    FROM regexp_split_to_table(regexp_replace(translate(lower(coalesce(texto, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'), '[^a-z]+', ' ', 'g'), ' ') w
    WHERE w <> '' AND w NOT IN ('eje', 'ejes', 'estrategico', 'estrategica', 'y', 'e', 'de', 'del', 'la', 'las', 'el', 'los', 'en', 'para', 'con', 'a', 'al', 'o', 'u', 'por');
$$;

CREATE FUNCTION sisplan.numero_eje(texto text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT (regexp_match(lower(coalesce(texto, '')), 'eje[^0-9]{0,20}([0-9]{1,2})'))[1]::integer;
$$;

-- Situación vigente de la alineación de cada producto de un POA vinculado (RF-035): ejes de la versión con su
-- orden, último vínculo y última resolución, y los hallazgos que siguen abiertos. Respeta RLS (SECURITY INVOKER).
CREATE FUNCTION sisplan.alineacion_poa(poa uuid)
RETURNS TABLE (producto_id uuid, producto text, eje_declarado text, vinculo_id uuid, eje_id uuid, objetivo_id uuid,
               resolucion_id uuid, resolucion text, hallazgos jsonb, sugerencias jsonb, pendiente boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    WITH plan AS (
        SELECT p.id, p.pei_version_id, p.fecha_inicio, p.fecha_fin, v.pei_id, v.numero, v.fecha_inicio pei_inicio, v.fecha_fin pei_fin
        FROM sisplan.poa p JOIN sisplan.pei_version v ON v.id = p.pei_version_id WHERE p.id = poa
    ), ejes AS (
        SELECT e.id, n.nombre, n.activo, row_number() OVER (ORDER BY e.creado_en, e.id)::integer orden, sisplan.palabras_eje(n.nombre) palabras
        FROM plan JOIN sisplan.eje e ON e.pei_version_id = plan.pei_version_id
        CROSS JOIN LATERAL (SELECT ev.nombre, ev.activo FROM sisplan.eje_version ev WHERE ev.eje_id = e.id ORDER BY ev.revision DESC LIMIT 1) n
    ), productos AS (
        SELECT pr.id, pr.nombre, pr.eje_declarado,
               (SELECT a FROM sisplan.poa_alineacion a WHERE a.producto_id = pr.id AND (a.tipo = 'vinculo' OR a.resolucion = 'corregido')
                ORDER BY a.registrada_en DESC, a.id DESC LIMIT 1) vinculo,
               (SELECT a FROM sisplan.poa_alineacion a WHERE a.producto_id = pr.id AND a.tipo = 'resolucion'
                ORDER BY a.registrada_en DESC, a.id DESC LIMIT 1) decision
        FROM plan JOIN sisplan.poa_producto pr ON pr.poa_id = plan.id
        LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id = pr.id AND f.poa_id = pr.poa_id
        WHERE coalesce(f.estado, 'borrador') <> 'descartado'
    ), evaluados AS (
        SELECT pr.*, (pr.vinculo).eje_id veje, (pr.vinculo).objetivo_id vobj, e.nombre eje_nombre, e.activo eje_activo, e.palabras,
               o.eje_id objetivo_eje, o.activo objetivo_activo, o.id objetivo_existe,
               (SELECT jsonb_agg(h ORDER BY h->>'codigo') FROM (
                   SELECT jsonb_build_object('codigo', 'sin_eje', 'detalle', 'El producto no tiene eje estratégico vinculado.') h WHERE (pr.vinculo).eje_id IS NULL
                   UNION ALL SELECT jsonb_build_object('codigo', 'referencia_inexistente', 'detalle', 'El eje vinculado no pertenece a la versión del PEI del POA.')
                       WHERE (pr.vinculo).eje_id IS NOT NULL AND e.id IS NULL
                   UNION ALL SELECT jsonb_build_object('codigo', 'eje_inactivo', 'detalle', 'El eje vinculado está inactivo.') WHERE e.activo IS FALSE
                   UNION ALL SELECT jsonb_build_object('codigo', 'objetivo_de_otro_eje', 'detalle', 'El objetivo pertenece a otro eje.')
                       WHERE (pr.vinculo).objetivo_id IS NOT NULL AND o.eje_id IS DISTINCT FROM (pr.vinculo).eje_id
                   UNION ALL SELECT jsonb_build_object('codigo', 'objetivo_inactivo', 'detalle', 'El objetivo vinculado está inactivo.') WHERE o.activo IS FALSE
                   UNION ALL SELECT jsonb_build_object('codigo', 'denominacion_distinta',
                       'detalle', format('El producto declara «%s» y el eje vinculado se llama «%s».', pr.eje_declarado, e.nombre))
                       WHERE pr.eje_declarado IS NOT NULL AND e.id IS NOT NULL AND sisplan.palabras_eje(pr.eje_declarado) <> e.palabras
                   UNION ALL SELECT jsonb_build_object('codigo', 'vigencia_incompatible', 'detalle', 'El POA queda fuera de la vigencia de la versión del PEI.')
                       FROM plan WHERE plan.fecha_inicio < plan.pei_inicio OR plan.fecha_fin > plan.pei_fin
                   UNION ALL SELECT jsonb_build_object('codigo', 'version_posterior', 'detalle', 'Se publicó una versión posterior del PEI; revisar el vínculo.')
                       FROM plan WHERE EXISTS (SELECT FROM sisplan.pei_version n WHERE n.pei_id = plan.pei_id AND n.numero > plan.numero AND n.estado = 'publicado')
               ) t) hallazgos
        FROM productos pr
        LEFT JOIN ejes e ON e.id = (pr.vinculo).eje_id
        LEFT JOIN sisplan.objetivo o ON o.id = (pr.vinculo).objetivo_id
    )
    SELECT x.id, x.nombre, x.eje_declarado, (x.vinculo).id, x.veje, x.vobj, (x.decision).id, (x.decision).resolucion,
           coalesce(x.hallazgos, '[]'::jsonb),
           -- Sugerencias: misma denominación normalizada, palabras en común o número de eje declarado; nunca se asignan.
           coalesce((SELECT jsonb_agg(jsonb_build_object('ejeId', e.id, 'nombre', e.nombre, 'motivo', s.motivo) ORDER BY s.peso DESC, e.orden)
               FROM ejes e CROSS JOIN LATERAL (
                   SELECT CASE WHEN e.palabras = sisplan.palabras_eje(x.eje_declarado) THEN 3
                               WHEN sisplan.numero_eje(x.eje_declarado) = e.orden THEN 2 ELSE 1 END peso,
                          concat_ws(' · ',
                              CASE WHEN e.palabras = sisplan.palabras_eje(x.eje_declarado) THEN 'mismas palabras en otro orden o forma' END,
                              CASE WHEN sisplan.numero_eje(x.eje_declarado) = e.orden THEN format('eje número %s', e.orden) END,
                              CASE WHEN e.palabras <> sisplan.palabras_eje(x.eje_declarado) AND cardinality(ARRAY(
                                  SELECT unnest(e.palabras) INTERSECT SELECT unnest(sisplan.palabras_eje(x.eje_declarado)))) > 0
                                  THEN 'palabras en común' END) motivo) s
               WHERE x.eje_declarado IS NOT NULL AND e.activo AND e.id IS DISTINCT FROM x.veje AND s.motivo <> ''), '[]'::jsonb),
           -- Pendiente si hay hallazgos y no hay una resolución posterior al último vínculo.
           -- Una corrección es a la vez vínculo y resolución, así que no queda pendiente por sí misma.
           x.hallazgos IS NOT NULL AND ((x.decision).id IS NULL
               OR (x.decision).registrada_en < coalesce((x.vinculo).registrada_en, '-infinity'::timestamptz))
    FROM evaluados x
    ORDER BY x.nombre, x.id;
$$;
GRANT EXECUTE ON FUNCTION sisplan.alineacion_poa(uuid) TO sisplan_app;
