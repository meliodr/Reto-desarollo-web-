-- No se reescriben expedientes anteriores que compartían una vigencia.
CREATE FUNCTION sisplan.comprobar_expediente_pei() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.numero <> 1 OR (TG_OP='UPDATE' AND
        (OLD.fecha_inicio, OLD.fecha_fin)=(NEW.fecha_inicio, NEW.fecha_fin)) THEN
        RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(1856372218, hashtext(NEW.institucion_id::text));
    IF EXISTS (SELECT FROM sisplan.pei_version v
        WHERE v.institucion_id=NEW.institucion_id AND v.pei_id<>NEW.pei_id
          AND v.numero=1 AND v.estado<>'rechazado'
          AND (v.fecha_inicio,v.fecha_fin)=(NEW.fecha_inicio,NEW.fecha_fin)) THEN
        RAISE EXCEPTION 'Ya existe un PEI para la vigencia' USING ERRCODE='23505', CONSTRAINT='pei_expediente_unico';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER expediente_pei BEFORE INSERT OR UPDATE OF fecha_inicio,fecha_fin ON sisplan.pei_version
    FOR EACH ROW EXECUTE FUNCTION sisplan.comprobar_expediente_pei();
