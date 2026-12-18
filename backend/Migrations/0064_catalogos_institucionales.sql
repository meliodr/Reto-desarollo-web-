-- RF-008. Los códigos ya referidos no se eliminan. Cada propuesta conserva
-- la versión previa del valor, la consulta y la decisión, incluidos los rechazos.
ALTER TABLE sisplan.unidad_medida
    ADD COLUMN activa boolean NOT NULL DEFAULT true,
    ADD COLUMN revision bigint NOT NULL DEFAULT 1;

CREATE TABLE sisplan.catalogo_institucional (
    institucion_id uuid NOT NULL REFERENCES sisplan.institucion(id),
    tipo text NOT NULL CHECK (tipo IN ('insumo','parametro')),
    codigo text NOT NULL,
    nombre text NOT NULL,
    valor text,
    activo boolean NOT NULL,
    revision bigint NOT NULL,
    PRIMARY KEY(institucion_id,tipo,codigo),
    CHECK ((tipo='parametro')=(valor IS NOT NULL))
);
CREATE TABLE sisplan.solicitud_catalogo (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institucion_id uuid NOT NULL REFERENCES sisplan.institucion(id),
    tipo text NOT NULL CHECK (tipo IN ('unidad','insumo','parametro')),
    codigo text NOT NULL CHECK (length(codigo) BETWEEN 1 AND 80),
    nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 250),
    valor text CHECK (length(btrim(valor)) BETWEEN 1 AND 500),
    activo boolean NOT NULL,
    revision_base bigint NOT NULL,
    anterior jsonb,
    motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 1 AND 1000),
    estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','consultada','aprobada','rechazada')),
    solicitante_emisor text NOT NULL DEFAULT current_setting('sisplan.emisor'),
    solicitante_sujeto text NOT NULL DEFAULT current_setting('sisplan.sujeto'),
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    consulta text,
    consulta_emisor text,
    consulta_sujeto text,
    consultada_en timestamptz,
    decision text,
    decision_emisor text,
    decision_sujeto text,
    decidida_en timestamptz,
    CHECK ((tipo='parametro')=(valor IS NOT NULL))
);
CREATE UNIQUE INDEX propuesta_catalogo_abierta
    ON sisplan.solicitud_catalogo(institucion_id,tipo,codigo)
    WHERE estado IN ('pendiente','consultada');
CREATE INDEX historia_catalogo ON sisplan.solicitud_catalogo(institucion_id,creada_en DESC);
ALTER TABLE sisplan.catalogo_institucional ENABLE ROW LEVEL SECURITY;
ALTER TABLE sisplan.solicitud_catalogo ENABLE ROW LEVEL SECURITY;
CREATE POLICY lectura ON sisplan.catalogo_institucional FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_institucional() IS NOT NULL
    AND (activo OR sisplan.rol_institucional() IN ('AdministradorInstitucional','DirectorPlanificacion','SuperAdministrador','Auditor')));
CREATE POLICY lectura ON sisplan.solicitud_catalogo FOR SELECT TO sisplan_app USING (
    institucion_id=sisplan.institucion_actual() AND sisplan.rol_institucional()
       IN ('AdministradorInstitucional','DirectorPlanificacion','SuperAdministrador','Auditor'));
GRANT SELECT ON sisplan.catalogo_institucional,sisplan.solicitud_catalogo TO sisplan_app;
CREATE TRIGGER auditar_solicitud AFTER INSERT OR UPDATE ON sisplan.solicitud_catalogo
    FOR EACH ROW EXECUTE FUNCTION sisplan.registrar_cambio();

CREATE VIEW sisplan.valores_catalogo WITH (security_invoker=true) AS
    SELECT institucion_id,'unidad'::text tipo,codigo,nombre,NULL::text valor,activa activo,revision
    FROM sisplan.unidad_medida
    UNION ALL
    SELECT institucion_id,tipo,codigo,nombre,valor,activo,revision FROM sisplan.catalogo_institucional;
GRANT SELECT ON sisplan.valores_catalogo TO sisplan_app;

CREATE FUNCTION sisplan.proponer_catalogo(clase text, clave text, etiqueta text, dato text,
    habilitar boolean, base bigint, razon text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    institucion uuid := sisplan.institucion_actual();
    previo jsonb;
    solicitud uuid;
BEGIN
    IF sisplan.rol_institucional() IS DISTINCT FROM 'AdministradorInstitucional' THEN
        RAISE EXCEPTION 'Sin permiso de propuesta' USING ERRCODE='42501';
    END IF;
    SELECT jsonb_build_object('nombre',v.nombre,'activo',v.activo,'valor',v.valor,'revision',v.revision) INTO previo
      FROM sisplan.valores_catalogo v WHERE institucion_id=institucion AND tipo=clase AND codigo=clave;
    IF base IS DISTINCT FROM coalesce((previo->>'revision')::bigint,0)
       OR (base=0 AND (NOT habilitar OR clave !~ '^[a-z0-9][a-z0-9_-]{0,79}$')) THEN RETURN NULL; END IF;
    IF NOT habilitar THEN
        -- Una baja no cambia el texto de las referencias anteriores.
        etiqueta:=previo->>'nombre';
        dato:=previo->>'valor';
    END IF;
    IF previo IS NOT NULL AND (etiqueta,dato,habilitar) IS NOT DISTINCT FROM
        (previo->>'nombre',previo->>'valor',(previo->>'activo')::boolean) THEN RETURN NULL; END IF;
    INSERT INTO sisplan.solicitud_catalogo(institucion_id,tipo,codigo,nombre,valor,activo,revision_base,anterior,motivo)
    VALUES (institucion,clase,clave,etiqueta,dato,habilitar,base,previo,razon)
    ON CONFLICT DO NOTHING RETURNING id INTO solicitud;
    RETURN solicitud;
END $$;

CREATE FUNCTION sisplan.resolver_catalogo(solicitud uuid, comentario text, aprobar boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    fila sisplan.solicitud_catalogo;
    actor_emisor text := current_setting('sisplan.emisor');
    actor_sujeto text := current_setting('sisplan.sujeto');
    resultado text;
BEGIN
    IF sisplan.rol_institucional() IS DISTINCT FROM
       (CASE WHEN aprobar IS NULL THEN 'DirectorPlanificacion' ELSE 'SuperAdministrador' END) THEN
        RAISE EXCEPTION 'Rol inválido para esta etapa' USING ERRCODE='42501';
    END IF;
    IF coalesce(length(btrim(comentario)),0) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'Falta el motivo' USING ERRCODE='22023';
    END IF;
    SELECT * INTO fila FROM sisplan.solicitud_catalogo WHERE id=solicitud AND institucion_id=sisplan.institucion_actual()
        AND estado=CASE WHEN aprobar IS NULL THEN 'pendiente' ELSE 'consultada' END FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF (fila.solicitante_emisor,fila.solicitante_sujeto)=(actor_emisor,actor_sujeto)
       OR (fila.consulta_emisor,fila.consulta_sujeto)=(actor_emisor,actor_sujeto) THEN
        RAISE EXCEPTION 'Se requieren actores distintos' USING ERRCODE='42501';
    END IF;
    IF aprobar IS NULL THEN
        UPDATE sisplan.solicitud_catalogo SET estado='consultada',consulta=comentario,
            consulta_emisor=actor_emisor,consulta_sujeto=actor_sujeto,consultada_en=clock_timestamp()
        WHERE id=solicitud;
        RETURN 'consultada';
    END IF;
    IF aprobar THEN
        IF fila.tipo='unidad' THEN
            IF fila.revision_base=0 THEN
                INSERT INTO sisplan.unidad_medida(institucion_id,codigo,nombre)
                VALUES(fila.institucion_id,fila.codigo,fila.nombre) ON CONFLICT DO NOTHING;
            ELSE
                UPDATE sisplan.unidad_medida SET nombre=fila.nombre,activa=fila.activo,revision=revision+1
                WHERE institucion_id=fila.institucion_id AND codigo=fila.codigo AND revision=fila.revision_base;
            END IF;
        ELSE
            INSERT INTO sisplan.catalogo_institucional AS v(institucion_id,tipo,codigo,nombre,valor,activo,revision)
            VALUES(fila.institucion_id,fila.tipo,fila.codigo,fila.nombre,fila.valor,fila.activo,fila.revision_base+1)
            ON CONFLICT(institucion_id,tipo,codigo) DO UPDATE SET nombre=excluded.nombre,valor=excluded.valor,
                activo=excluded.activo,revision=excluded.revision WHERE v.revision=fila.revision_base;
        END IF;
        IF NOT FOUND THEN RETURN NULL; END IF;
    END IF;
    resultado:=CASE WHEN aprobar THEN 'aprobada' ELSE 'rechazada' END;
    UPDATE sisplan.solicitud_catalogo SET estado=resultado,decision=comentario,
        decision_emisor=actor_emisor,decision_sujeto=actor_sujeto,decidida_en=clock_timestamp()
    WHERE id=solicitud;
    RETURN resultado;
END $$;
REVOKE ALL ON FUNCTION sisplan.proponer_catalogo,sisplan.resolver_catalogo FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.proponer_catalogo,sisplan.resolver_catalogo TO sisplan_app;

-- La FK conserva las referencias antiguas. Una unidad en desuso ya no puede
-- asignarse a una actividad nueva, incluso si la baja concurre con la escritura.
CREATE FUNCTION sisplan.comprobar_unidad_vigente() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF TG_OP='INSERT' OR (NEW.institucion_id,NEW.unidad) IS DISTINCT FROM (OLD.institucion_id,OLD.unidad) THEN
        PERFORM 1 FROM sisplan.unidad_medida
        WHERE institucion_id=NEW.institucion_id AND codigo=NEW.unidad AND activa FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Unidad no disponible' USING ERRCODE='23514',CONSTRAINT='unidad_vigente';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sisplan.comprobar_unidad_vigente FROM PUBLIC;
CREATE TRIGGER unidad_vigente BEFORE INSERT OR UPDATE OF unidad,institucion_id ON sisplan.poa_actividad
    FOR EACH ROW EXECUTE FUNCTION sisplan.comprobar_unidad_vigente();
