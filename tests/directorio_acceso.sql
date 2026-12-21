-- Solo ensayo F0. La fuente laboral se carga con el propietario de la base.
BEGIN;
-- Otra candidata para el alta en Chromium; el ensayo HTTP ya registra Instituto Valle.
INSERT INTO sisplan.fuente_institucion(id,nombre,administrador_emisor,administrador_sujeto)
SELECT '00000000-0000-4000-8000-000000000004','Instituto Costa',administrador_emisor,administrador_sujeto
FROM sisplan.fuente_institucion WHERE id='00000000-0000-4000-8000-000000000003';
WITH personas(cuenta,institucion,nombre,cargo,area,encargado,activo) AS (VALUES
    (3,1,'Luz Gómez','Directora',102,true,true),
    (4,1,'Rosa Díaz','Analista',101,false,true),
    (10,2,'Luis Méndez','Analista',201,false,true),
    (16,1,'Elena Díaz','Ingeniera',102,false,true),
    (17,1,'Juan Pérez','Analista',102,false,false),
    (18,1,'Ada Soto','Archivista',103,false,true))
INSERT INTO sisplan.directorio_laboral
    (institucion_id,emisor,sujeto,nombre,cargo,dependencia_id,centro_costo,nivel,encargado,activo)
SELECT ('00000000-0000-4000-8000-'||lpad(institucion::text,12,'0'))::uuid,
       'http://127.0.0.1:8080/realms/sisplan','30000000-0000-4000-8000-'||lpad(cuenta::text,12,'0'),
       nombre,cargo,('00000000-0000-4000-8000-'||lpad(area::text,12,'0'))::uuid,
       'CC-'||area,CASE WHEN encargado THEN 1 ELSE 2 END,encargado,activo
FROM personas;

-- RF-051. La pendiente más antigua debe permanecer visible tras 200 resoluciones.
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
SET LOCAL sisplan.emisor='http://127.0.0.1:8080/realms/sisplan';
SET LOCAL sisplan.sujeto='30000000-0000-4000-8000-000000000002';
INSERT INTO sisplan.solicitud_acceso(solicitante_emisor,solicitante_sujeto,
    objetivo_emisor,objetivo_sujeto,operacion,motivo,creada_en)
VALUES (current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'),
    current_setting('sisplan.emisor'),'30000000-0000-4000-8000-000000000003',
    'deshabilitar','Pendiente RF-051',now()-interval '2 days');
INSERT INTO sisplan.solicitud_acceso(solicitante_emisor,solicitante_sujeto,
    objetivo_emisor,objetivo_sujeto,operacion,motivo,creada_en,estado,
    decision_emisor,decision_sujeto,decidida_en)
SELECT current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'),
    current_setting('sisplan.emisor'),'30000000-0000-4000-8000-000000000004',
    'deshabilitar','Resuelta RF-051 '||i,now()-interval '1 day'+i*interval '1 minute','rechazada',
    current_setting('sisplan.emisor'),'30000000-0000-4000-8000-000000000001',
    now()-interval '1 day'+i*interval '1 minute'+interval '1 second'
FROM generate_series(1,200) i;
COMMIT;
