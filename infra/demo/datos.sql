\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=sisplan,public;
SET LOCAL sisplan.institucion_id='00000000-0000-4000-8000-000000000001';
SET LOCAL sisplan.sujeto='30000000-0000-4000-8000-000000000004';
DO $demo$
DECLARE
 inst uuid:=institucion_actual(); area uuid:='00000000-0000-4000-8000-000000000101';
 analista text:=current_setting('sisplan.sujeto'); responsable text:='30000000-0000-4000-8000-000000000005';
 em text; plan uuid:='dea00000-0000-4000-8000-000000002026'; ver uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); comp uuid:=gen_random_uuid(); oficial uuid:=gen_random_uuid();
 ejeid uuid; objetivoid uuid; indicadorid uuid; anterior text:=''; fila jsonb; n int:=0;
 prod uuid; act uuid; pv uuid; avance uuid; mes date; meta numeric; valor_demo numeric; q int; m int;
BEGIN
 IF current_database() !~ '^sisplan_(main_c7d2096|demo_[a-z0-9_]+)$' THEN RAISE EXCEPTION 'Solo para copias locales de demostración'; END IF;
 PERFORM pg_advisory_xact_lock(206026);
 IF EXISTS(SELECT FROM pei WHERE id=plan) THEN RAISE NOTICE 'Demo ya instalada'; RETURN; END IF;
 SELECT emisor INTO STRICT em FROM membresia WHERE sujeto=analista AND institucion_id=inst AND activa AND emisor=current_setting('demo.emisor');
 PERFORM set_config('sisplan.emisor',em,true);
 INSERT INTO pei(id) VALUES(plan);
 INSERT INTO pei_version(id,pei_id,nombre,tipo,fecha_inicio,fecha_fin,mision,vision,valores,estado,catalogo_digemaps_cargado)
 VALUES(ver,plan,'PEI 2025–2028 · Demo DIGEMAPS','ordinario','2025-01-01','2028-12-31','Fortalecer la gestión sanitaria.','Servicios de calidad y accesibles.','Integridad, servicio y transparencia','publicado',true);
 FOR fila IN SELECT jsonb_array_elements(:objetivos) LOOP
  IF anterior<>fila->>'eje' THEN
   anterior:=fila->>'eje'; ejeid:=gen_random_uuid();
   INSERT INTO eje(id,pei_version_id) VALUES(ejeid,ver);
   INSERT INTO eje_version(eje_id,revision,nombre,activo) VALUES(ejeid,1,anterior,true);
  END IF;
  objetivoid:=gen_random_uuid(); indicadorid:=gen_random_uuid(); n:=n+1;
  INSERT INTO objetivo(id,eje_id,eje_revision,codigo,nombre,descripcion,resultado_esperado,linea_accion)
  VALUES(objetivoid,ejeid,1,fila->>'codigo',fila->>'nombre',fila->>'descripcion',fila->>'resultadoEsperado',fila->>'lineaAccion');
  INSERT INTO indicador(id,objetivo_id,nombre,formula,unidad,linea_base,meta,frecuencia,origen_digemaps,listo_para_medir)
  VALUES(indicadorid,objetivoid,left(fila->>'indicador',200),'Porcentaje de la meta de demostración','porcentaje',0,100,'Trimestral',true,DEFAULT);
  FOR q IN 1..3 LOOP
   mes:=make_date(2026,q*3-2,1); valor_demo:=CASE WHEN n<=8+q*3 THEN 100 ELSE 50+(n*7+q*5)%45 END;
   INSERT INTO pei_medicion_oficial(id,pei_version_id,indicador_id,periodo_inicio,periodo_fin,valor,valor_calculado,cumplimiento_porcentual,cumple,unidad,frecuencia,metodo,meta,evidencia_url,estado,registrada_en,revisada_en,revision_ficha)
   VALUES(gen_random_uuid(),ver,indicadorid,mes,mes+interval '3 months -1 day',valor_demo,valor_demo,valor_demo,valor_demo>=100,'porcentaje','Trimestral','valor_directo',100,'https://example.org/demo/'||n||'/'||q,'validada',mes+interval '3 months',mes+interval '3 months 1 day',1);
  END LOOP;
 END LOOP;
 INSERT INTO poa(id,pei_id,pei_version_id,anio,fecha_inicio,fecha_fin,estado,dependencia_id) VALUES(op,plan,ver,2026,'2026-01-01','2026-12-31','publicado',area);
 INSERT INTO poa_composicion_area(id,poa_id,dependencia_id,estado) VALUES(comp,op,area,'publicada');
 n:=0;
 FOR fila IN SELECT jsonb_array_elements(:actividades) LOOP
  n:=n+1; prod:=gen_random_uuid(); act:=gen_random_uuid(); pv:=gen_random_uuid();
  INSERT INTO poa_producto(id,poa_id,nombre,dependencia_id) VALUES(prod,op,left(split_part(fila->>'producto',chr(10),1),250),area);
  INSERT INTO poa_producto_flujo(producto_id,poa_id,estado) VALUES(prod,op,'aprobado_tecnico');
  INSERT INTO poa_actividad(id,poa_id,producto_id,nombre,meta,unidad,responsable_emisor,responsable_sujeto,fecha_inicio,fecha_fin,meses,regla)
  VALUES(act,op,prod,left(coalesce(nullif(fila->>'nombre',''),nullif(trim(split_part(fila->>'producto',chr(10),2)),''),fila->>'producto'),250),
   (SELECT sum(v::numeric) FROM jsonb_array_elements_text(fila->'meses') v),lower(fila->>'unidad'),em,responsable,'2026-01-01',date '2026-12-31'-((n*5)%17),fila->'meses','acumulativa');
  INSERT INTO poa_producto_version(id,poa_id,producto_id,numero,contenido) SELECT pv,op,prod,1,jsonb_build_object('nombre',p.nombre,'dependencia_id',p.dependencia_id,'actividades',jsonb_build_array(to_jsonb(a))) FROM poa_producto p JOIN poa_actividad a ON a.producto_id=p.id WHERE p.id=prod;
  INSERT INTO poa_composicion_producto(institucion_id,composicion_id,producto_id,version_id) VALUES(inst,comp,prod,pv);
 END LOOP;
 INSERT INTO poa_version_oficial(id,poa_id,numero,composiciones) VALUES(oficial,op,1,ARRAY[comp]);
 PERFORM set_config('sisplan.sujeto',responsable,true);
 n:=0;
 FOR act,prod,pv,fila IN SELECT a.id,a.producto_id,v.id,a.meses FROM poa_actividad a JOIN poa_producto_version v ON v.producto_id=a.producto_id WHERE a.poa_id=op ORDER BY a.nombre LOOP
  n:=n+1;
  FOR m IN 1..10 LOOP
   meta:=(fila->>(m-1))::numeric; IF meta IS NULL THEN CONTINUE; END IF;
   mes:=make_date(2026,m,1);avance:=gen_random_uuid();
   valor_demo:=CASE WHEN (n+m)%5=0 OR m>=9 THEN 0 WHEN meta>1 AND n%3=0 THEN meta-1 ELSE meta END;
   INSERT INTO poa_ejecucion(id,poa_id,actividad_id,periodo,valor,resultado,desviacion,registrada_en,poa_version_id,producto_version_id,meta_al_declarar)
   VALUES(avance,op,act,mes,valor_demo,'Seguimiento mensual · demo',CASE WHEN valor_demo<meta THEN 'Entrega pendiente de revisión' END,mes+interval '1 month -1 day',oficial,pv,meta);
   INSERT INTO poa_evidencia(id,ejecucion_id,version,tipo,referencia,estado,registrada_en)
   VALUES(gen_random_uuid(),avance,1,'acta','Acta de demostración '||n||'/'||m,CASE WHEN m>=9 THEN 'presentada' ELSE 'validada' END,mes+interval '1 month -1 day');
   IF m=10 THEN
    INSERT INTO poa_reprogramacion(poa_id,producto_id,actividad_id,version_base,origen,destino,cantidad,motivo,original,reconocido,reservado)
    VALUES(op,prod,act,pv,mes,'2026-12-01',1,'Reprogramar una entrega pendiente de infraestructura · demo',meta,0,0);
   END IF;
  END LOOP;
 END LOOP;
 UPDATE indicador i SET sentido='ascendente',metodo_calculo='valor_directo'
 FROM objetivo o JOIN eje e ON e.id=o.eje_id WHERE i.objetivo_id=o.id AND e.pei_version_id=ver AND i.metodo_calculo IS NULL;
 UPDATE pei_version SET revision=5 WHERE id=ver AND revision=1;
 INSERT INTO pei_transicion(pei_version_id,revision,accion,estado_anterior,estado_nuevo,emisor,sujeto,registrada_en)
 SELECT ver,r,accion,desde,hasta,em,'30000000-0000-4000-8000-00000000000'||actor,date '2024-12-01'+r
 FROM (VALUES(2,'enviar','borrador','en_revision',4),(3,'revisar','en_revision','en_revision',3),
 (4,'aprobar','en_revision','aprobado',8),(5,'publicar','aprobado','publicado',3)) t(r,accion,desde,hasta,actor);
 UPDATE poa SET revision=6 WHERE id=op AND revision=1;
 INSERT INTO poa_transicion(id,poa_id,revision,accion,estado_anterior,estado_nuevo,emisor,sujeto,registrada_en)
 SELECT gen_random_uuid(),op,r,accion,desde,hasta,em,'30000000-0000-4000-8000-00000000000'||actor,date '2025-12-01'+r
 FROM (VALUES(2,'enviar','borrador','en_revision',3),(3,'aprobar_area','en_revision','aprobado_area',8),
 (4,'consolidar','aprobado_area','consolidado',3),(5,'aprobar','consolidado','aprobado',8),
 (6,'publicar','aprobado','publicado',3)) t(r,accion,desde,hasta,actor);
END $demo$;
-- Ampliación de la demostración: calendario trimestral aprobado, mediciones por revisar u observadas y evidencias
-- observadas. Cada parte comprueba si ya existe, así que también completa demos cargadas antes de esta ampliación.
DO $ampliacion$
DECLARE
 inst uuid:=institucion_actual(); plan uuid:='dea00000-0000-4000-8000-000000002026';
 direccion text:='30000000-0000-4000-8000-000000000003'; zona text:='America/Santo_Domingo';
 feriados date[]:=ARRAY['2026-01-01','2026-01-06','2026-01-21','2026-01-26','2026-02-27','2026-04-03','2026-05-01',
  '2026-06-04','2026-08-16','2026-09-24','2026-11-09','2026-12-25','2027-01-01','2027-01-06','2027-01-21','2027-01-26','2027-02-27']::date[];
 ver uuid; op uuid; em text; trimestre date; fin date; apertura date; dias int; cal uuid; fila record; n int:=0;
BEGIN
 IF current_database() !~ '^sisplan_(main_c7d2096|demo_[a-z0-9_]+)$' THEN RAISE EXCEPTION 'Solo para copias locales de demostración'; END IF;
 SELECT id INTO ver FROM pei_version WHERE pei_id=plan AND estado='publicado' ORDER BY numero DESC LIMIT 1;
 IF ver IS NULL THEN RETURN; END IF;
 SELECT id INTO op FROM poa WHERE pei_id=plan AND anio=2026;
 SELECT emisor INTO STRICT em FROM membresia WHERE sujeto=current_setting('sisplan.sujeto') AND institucion_id=inst AND activa AND emisor=current_setting('demo.emisor');
 PERFORM set_config('sisplan.emisor',em,true);
 PERFORM set_config('sisplan.sujeto',direccion,true);

 -- Calendario de 2026 y primer trimestre de 2027, con la misma regla de la API: la evaluación abre 20 días hábiles
 -- antes del fin del trimestre y la fase de cierre empieza 9 días antes.
 FOREACH trimestre IN ARRAY ARRAY['2026-01-01','2026-04-01','2026-07-01','2026-10-01','2027-01-01']::date[] LOOP
  CONTINUE WHEN EXISTS(SELECT FROM calendario_aprobado WHERE institucion_id=inst AND calendario_aprobado.periodo=trimestre);
  fin:=(trimestre+interval '3 months -1 day')::date; apertura:=fin; dias:=0;
  WHILE dias<20 LOOP
   apertura:=apertura-1;
   IF extract(isodow FROM apertura)<6 AND NOT apertura=ANY(feriados) THEN dias:=dias+1; END IF;
  END LOOP;
  cal:=gen_random_uuid();
  INSERT INTO calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes,registrada_en)
  VALUES(cal,trimestre,zona,ARRAY(SELECT f FROM unnest(feriados) f WHERE f BETWEEN trimestre AND fin ORDER BY f),apertura,fin-9,
   ((fin-3)+time '16:00') AT TIME ZONE zona,((trimestre+14)+time '08:00') AT TIME ZONE zona,((trimestre+45)+time '17:00') AT TIME ZONE zona,
   trimestre-interval '20 days');
  INSERT INTO calendario_aprobado(periodo,calendario_id,registrada_en) VALUES(trimestre,cal,trimestre-interval '15 days');
 END LOOP;

 -- Mediciones del tercer trimestre: tres esperan validación, una está observada y dos conservan un intento observado.
 IF NOT EXISTS(SELECT FROM pei_medicion_oficial WHERE pei_version_id=ver AND estado<>'validada') THEN
  FOR fila IN SELECT m.id, m.indicador_id, m.valor, row_number() OVER (ORDER BY o.codigo) AS orden
   FROM pei_medicion_oficial m JOIN indicador i ON i.id=m.indicador_id JOIN objetivo o ON o.id=i.objetivo_id
   WHERE m.pei_version_id=ver AND m.periodo_inicio='2026-07-01' LOOP
   IF fila.orden>=18 THEN
    UPDATE pei_medicion_oficial SET estado='pendiente',revisada_en=NULL WHERE id=fila.id;
   ELSIF fila.orden=10 THEN
    UPDATE pei_medicion_oficial SET estado='observada',motivo_revision='El acta no indica el trimestre medido. Corrige la evidencia y registra de nuevo.' WHERE id=fila.id;
   ELSIF fila.orden IN (5,6) THEN
    INSERT INTO pei_medicion_oficial(id,pei_version_id,indicador_id,periodo_inicio,periodo_fin,valor,valor_calculado,cumplimiento_porcentual,cumple,unidad,frecuencia,metodo,meta,evidencia_url,estado,motivo_revision,registrada_en,revisada_en,revision_ficha)
    SELECT gen_random_uuid(),ver,indicador_id,periodo_inicio,periodo_fin,valor-10,valor-10,valor-10,false,unidad,frecuencia,metodo,meta,evidencia_url||'-borrador','observada',
     'Actualiza la evidencia.',registrada_en-interval '5 days',registrada_en-interval '4 days',revision_ficha
    FROM pei_medicion_oficial WHERE id=fila.id;
   END IF;
  END LOOP;
 END IF;

 -- Dos evidencias de agosto quedan observadas, con su revisión en el historial.
 IF op IS NOT NULL AND NOT EXISTS(SELECT FROM poa_evidencia e JOIN poa_ejecucion x ON x.id=e.ejecucion_id WHERE x.poa_id=op AND e.estado='observada') THEN
  FOR fila IN SELECT e.id FROM poa_evidencia e JOIN poa_ejecucion x ON x.id=e.ejecucion_id
   WHERE x.poa_id=op AND x.periodo='2026-08-01' AND e.estado='validada' ORDER BY e.referencia LIMIT 2 LOOP
   n:=n+1;
   UPDATE poa_evidencia SET estado='observada',observacion=CASE n WHEN 1 THEN 'Falta la firma del responsable del área.' ELSE 'El acta no corresponde al mes declarado.' END WHERE id=fila.id;
   INSERT INTO poa_evidencia_revision(id,evidencia_id,estado,observacion,registrada_en)
   SELECT gen_random_uuid(),id,'observada',observacion,'2026-09-04 10:00-04' FROM poa_evidencia WHERE id=fila.id;
  END LOOP;
 END IF;
END $ampliacion$;
COMMIT;
