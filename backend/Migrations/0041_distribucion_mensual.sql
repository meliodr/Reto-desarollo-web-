-- Para un valor final se mueve el corte completo sin ejecución a un mes libre;
-- no se suman porcentajes ni se atraviesa otro corte programado.
CREATE FUNCTION sisplan.meses_trasladados(meses jsonb, regla text, origen date, destino date, cantidad numeric, disponible numeric)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT AS $$
 WITH indices AS (SELECT extract(month FROM origen)::int-1 i,extract(month FROM destino)::int-1 j)
 SELECT CASE WHEN cantidad>0 AND cantidad<=disponible AND i<j AND extract(year FROM origen)=extract(year FROM destino) THEN CASE
   WHEN regla='acumulativa' THEN jsonb_set(jsonb_set(meses,ARRAY[i::text],to_jsonb(((meses->>i)::numeric-cantidad)::text)),ARRAY[j::text],to_jsonb((coalesce((meses->>j)::numeric,0)+cantidad)::text))
   WHEN regla='valor_final' AND cantidad=(meses->>i)::numeric AND NOT EXISTS(SELECT FROM generate_series(i+1,j) k WHERE meses->>k IS NOT NULL) THEN jsonb_set(jsonb_set(meses,ARRAY[i::text],'null'::jsonb),ARRAY[j::text],meses->i)
 END END FROM indices
$$;
