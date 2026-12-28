-- Alta independiente: el directorio laboral y las credenciales no se clonan.
CREATE FUNCTION sisplan.crear_institucion_generica(titulo text, administrador text, areas text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    nueva uuid := gen_random_uuid();
    em text := current_setting('sisplan.emisor',true);
    actor text := current_setting('sisplan.sujeto',true);
BEGIN
    IF sisplan.rol_institucional() IS DISTINCT FROM 'SuperAdministrador' OR NOT EXISTS (
        SELECT FROM sisplan.membresia m WHERE m.institucion_id=sisplan.institucion_actual()
          AND m.emisor=em AND m.sujeto=actor AND m.activa AND NOT m.solo_lectura
    ) THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE='42501'; END IF;
    IF coalesce(length(btrim(titulo)),0) NOT BETWEEN 1 AND 250 OR
       coalesce(cardinality(areas),0) NOT BETWEEN 1 AND 30 OR
       EXISTS (SELECT FROM unnest(areas) a WHERE coalesce(length(btrim(a)),0) NOT BETWEEN 1 AND 150) OR
       (SELECT count(DISTINCT lower(btrim(a))) FROM unnest(areas) a) <> cardinality(areas)
    THEN RAISE EXCEPTION 'Nombre o áreas inválidos' USING ERRCODE='22023'; END IF;
    PERFORM FROM sisplan.membresia m WHERE m.institucion_id=sisplan.institucion_actual()
        AND m.emisor=em AND m.sujeto=administrador AND m.sujeto<>actor
        AND m.rol='AdministradorInstitucional' AND m.activa AND NOT m.solo_lectura
        AND sisplan.vinculo_vigente(m) FOR SHARE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    LOCK TABLE sisplan.institucion IN SHARE ROW EXCLUSIVE MODE;
    IF EXISTS (SELECT FROM sisplan.institucion i WHERE lower(btrim(i.nombre))=lower(btrim(titulo)))
       OR EXISTS (SELECT FROM sisplan.fuente_institucion f WHERE lower(btrim(f.nombre))=lower(btrim(titulo)))
    THEN RETURN NULL; END IF;
    INSERT INTO sisplan.institucion(id,nombre,zona,motivo)
        VALUES(nueva,btrim(titulo),'America/Santo_Domingo','Alta genérica con administrador existente');
    INSERT INTO sisplan.membresia(emisor,sujeto,institucion_id,rol)
        VALUES(em,actor,nueva,'SuperAdministrador'),(em,administrador,nueva,'AdministradorInstitucional');
    INSERT INTO sisplan.dependencia(id,institucion_id,nombre)
        SELECT gen_random_uuid(),nueva,btrim(a) FROM unnest(areas) a;
    RETURN nueva;
END $$;
REVOKE ALL ON FUNCTION sisplan.crear_institucion_generica FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sisplan.crear_institucion_generica TO sisplan_app;
