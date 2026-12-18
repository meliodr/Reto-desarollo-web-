-- RF-010/050. La cuenta HTTP puede consultar la cabecera del cierre con RLS,
-- pero las columnas JSON originales quedan reservadas al propietario.
REVOKE SELECT ON sisplan.poa_cierre, sisplan.poa_cierre_anual FROM sisplan_app;
GRANT SELECT (id,institucion_id,poa_id,periodo,emisor,sujeto,registrado_en)
    ON sisplan.poa_cierre TO sisplan_app;
GRANT SELECT (id,institucion_id,poa_id,registrado_en) ON sisplan.poa_cierre_anual TO sisplan_app;

-- Resolver las cabeceras con los permisos del llamante. Las vistas externas
-- solo exponen la proyección del JSON y no permiten reordenar filtros externos.
CREATE VIEW sisplan.planes_con_cierre WITH (security_invoker=true) AS
SELECT p.institucion_id,p.id FROM sisplan.poa p
WHERE p.institucion_id=sisplan.institucion_actual()
    AND sisplan.rol_modulo('poa') NOT IN ('Involucrado','AdministradorInstitucional','SuperAdministrador');
CREATE VIEW sisplan.cierre_por_ambito WITH (security_barrier=true) AS
SELECT c.id,c.institucion_id,c.poa_id,c.periodo,c.emisor,c.sujeto,c.registrado_en,
       sisplan.cierre_visible(c.resultado,c.poa_id) resultado
FROM sisplan.poa_cierre c JOIN sisplan.planes_con_cierre p
    ON (p.institucion_id,p.id)=(c.institucion_id,c.poa_id);
CREATE VIEW sisplan.anual_por_ambito WITH (security_barrier=true) AS
SELECT c.id,c.institucion_id,c.poa_id,c.registrado_en,
       sisplan.anual_visible(c.resultado,c.poa_id) resultado
FROM sisplan.poa_cierre_anual c JOIN sisplan.planes_con_cierre p
    ON (p.institucion_id,p.id)=(c.institucion_id,c.poa_id);
GRANT SELECT ON sisplan.planes_con_cierre,sisplan.cierre_por_ambito,sisplan.anual_por_ambito TO sisplan_app;

-- Mantener la fórmula de 0031 usando la proyección autorizada.
-- Saldo de un mes de la versión vigente; las mediciones de otros meses no se suman.
CREATE OR REPLACE VIEW sisplan.poa_saldo_mes WITH (security_invoker=true) AS
SELECT ov.poa_id, pv.producto_id, pv.id AS producto_version_id, ov.id AS poa_version_id,
       (a->>'id')::uuid AS actividad_id, m.periodo, m.meta AS programado,
       CASE WHEN respaldo.validado THEN e.valor ELSE 0 END AS reconocido,
       CASE WHEN e.id IS NOT NULL AND NOT respaldo.validado AND NOT respaldo.rechazado THEN e.valor ELSE 0 END AS reservado,
       greatest(0,m.meta-CASE WHEN respaldo.rechazado THEN 0 ELSE coalesce(e.valor,0) END) AS disponible
FROM sisplan.poa p JOIN sisplan.poa_version_oficial ov ON ov.poa_id=p.id
CROSS JOIN LATERAL unnest(ov.composiciones) co(id)
JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=co.id
JOIN sisplan.poa_producto_version pv ON pv.id=cp.version_id
CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
CROSS JOIN LATERAL (SELECT make_date(p.anio, n::int,1) periodo, valor::numeric meta FROM jsonb_array_elements_text(a->'meses') WITH ORDINALITY mes(valor,n) WHERE valor IS NOT NULL) m
LEFT JOIN sisplan.poa_ejecucion e ON e.poa_id=p.id AND e.actividad_id=(a->>'id')::uuid AND e.periodo=m.periodo
LEFT JOIN sisplan.cierre_por_ambito c ON c.poa_id=p.id AND c.periodo=date_trunc('quarter',m.periodo)::date
CROSS JOIN LATERAL (SELECT coalesce(bool_and(CASE WHEN c.id IS NULL THEN coalesce(h.estado,v.estado)='validada' ELSE
                        r.decision IS NOT DISTINCT FROM 'validada' OR NOT EXISTS(SELECT FROM jsonb_array_elements(c.resultado->'actividades') f CROSS JOIN LATERAL jsonb_array_elements(f->'detallePendiente') d WHERE d->>'ejecucionId'=e.id::text AND (d->'evidencias') ? v.id::text) END),false) validado,
                           coalesce(bool_or(r.decision='rechazada'),false) rechazado
                    FROM sisplan.poa_evidencia v LEFT JOIN sisplan.poa_regularizacion r ON r.evidencia_id=v.id
                    LEFT JOIN LATERAL (SELECT estado FROM sisplan.poa_revision_efectiva WHERE evidencia_id=v.id ORDER BY registrada_en DESC,id DESC LIMIT 1) h ON true
                    WHERE v.ejecucion_id=e.id) respaldo
WHERE ov.numero=(SELECT max(x.numero) FROM sisplan.poa_version_oficial x WHERE x.poa_id=p.id);
GRANT SELECT ON sisplan.poa_saldo_mes TO sisplan_app;
