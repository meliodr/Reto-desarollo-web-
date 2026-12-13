BEGIN;
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition
  FROM pg_constraint
  WHERE conrelid='sisplan.poa_evidencia'::regclass AND contype='f'
    AND confrelid='sisplan.poa_ejecucion'::regclass;
  IF definition IS NULL THEN RAISE EXCEPTION 'Falta FK de evidencia a ejecución'; END IF;

  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid='sisplan.poa_ejecucion'::regclass AND contype='u'
      AND pg_get_constraintdef(oid)='UNIQUE (institucion_id, id)'
  ) THEN RAISE EXCEPTION 'Falta clave única compuesta de ejecución'; END IF;

  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid='sisplan.poa_evidencia_revision'::regclass AND contype='f'
      AND confrelid='sisplan.poa_evidencia'::regclass
  ) THEN RAISE EXCEPTION 'Falta FK de revisión a evidencia'; END IF;

  IF EXISTS (
    SELECT FROM pg_policies
    WHERE schemaname='sisplan' AND tablename IN ('poa_ejecucion','poa_evidencia','poa_evidencia_revision','poa_cierre','poa_regularizacion')
      AND concat_ws(' ',qual,with_check) LIKE '%institucion_id=institucion_id%'
  ) THEN RAISE EXCEPTION 'Una política compara institucion_id consigo misma'; END IF;

  IF (SELECT count(*) FROM pg_policies
      WHERE schemaname='sisplan' AND tablename IN ('poa_ejecucion','poa_evidencia','poa_evidencia_revision','poa_cierre','poa_regularizacion')
        AND policyname IN ('acceso_institucional','alta_institucional')) <> 10
  THEN RAISE EXCEPTION 'Faltan políticas de acceso institucional'; END IF;
END $$;

SET LOCAL ROLE sisplan_app;
SET LOCAL sisplan.institucion_id = '';
SET LOCAL sisplan.emisor = '';
SET LOCAL sisplan.sujeto = '';
SELECT count(*) FROM sisplan.poa_ejecucion;
SELECT count(*) FROM sisplan.poa_evidencia;
SELECT count(*) FROM sisplan.poa_cierre;
SELECT count(*) FROM sisplan.poa_regularizacion;
ROLLBACK;
