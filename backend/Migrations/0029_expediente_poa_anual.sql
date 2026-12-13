-- RF-009: el PEI vinculado no define otro expediente. Si hubiera duplicados
-- históricos, detener la migración, nunca elegir uno ni borrar sus referencias.
CREATE UNIQUE INDEX poa_expediente_institucional_anual ON sisplan.poa(institucion_id, anio);
