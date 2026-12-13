ALTER TABLE sisplan.poa_ejecucion
 ADD COLUMN meta_al_declarar numeric,
 ADD COLUMN consecuencia text CHECK(length(consecuencia)<=2000),
 ADD COLUMN accion_correctiva text CHECK(length(accion_correctiva)<=2000),
 ADD CONSTRAINT avance_parcial_con_motivo CHECK(meta_al_declarar IS NULL OR valor>=meta_al_declarar OR coalesce(length(trim(desviacion)),0)>0);