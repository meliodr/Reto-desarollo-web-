"""Ventanas de solicitudes del calendario trimestral (RF-042) para los recorridos HTTP de la CI."""
from participacion_srs import sql


def abrir_ventana(periodo):
    """Aprueba un calendario con la ventana de solicitudes abierta para el trimestre, si aún no tiene uno."""
    sql(f"""INSERT INTO sisplan.calendario_trimestral(id,periodo,zona,feriados,apertura,inicio_cierre,limite_entrega,inicio_solicitudes,limite_solicitudes)
        SELECT gen_random_uuid(),'{periodo}','UTC','{{}}',current_date-1,current_date,now()+interval '1 day',now()-interval '1 day',now()+interval '1 day'
        WHERE NOT EXISTS (SELECT FROM sisplan.calendario_aprobado WHERE periodo='{periodo}');
        INSERT INTO sisplan.calendario_aprobado(periodo,calendario_id)
        SELECT periodo,id FROM sisplan.calendario_trimestral WHERE periodo='{periodo}'
        ORDER BY registrada_en DESC LIMIT 1 ON CONFLICT DO NOTHING;""")


def ventana_solicitudes(periodo, abierta):
    """Abre o cierra la ventana de solicitudes del calendario aprobado del trimestre."""
    rango = ("now()-interval '1 day'", "now()+interval '1 day'") if abierta else ("now()-interval '2 days'", "now()-interval '1 day'")
    sql(f"""UPDATE sisplan.calendario_trimestral c SET inicio_solicitudes={rango[0]}, limite_solicitudes={rango[1]}
        FROM sisplan.calendario_aprobado a WHERE a.calendario_id=c.id AND a.periodo='{periodo}';""")
