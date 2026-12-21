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


def limites_inclusivos():
    # Una sola sentencia fija statement_timestamp() incluso al cruzar la medianoche local.
    sql("""DO $$
    DECLARE instante timestamptz := statement_timestamp(); fecha date := '2006-01-01';
    BEGIN
        UPDATE sisplan.calendario_trimestral SET zona='America/Santo_Domingo',
            apertura=(instante AT TIME ZONE 'America/Santo_Domingo')::date,
            limite_entrega=instante, inicio_solicitudes=instante, limite_solicitudes=instante WHERE periodo=fecha;
        IF NOT sisplan.ventana_abierta(fecha,false) OR NOT sisplan.ventana_abierta(fecha,true) THEN
            RAISE EXCEPTION 'El límite exacto debe admitir entregas y solicitudes';
        END IF;
        UPDATE sisplan.calendario_trimestral SET limite_entrega=instante-interval '1 microsecond',
            inicio_solicitudes=instante-interval '1 day', limite_solicitudes=instante-interval '1 microsecond' WHERE periodo=fecha;
        IF sisplan.ventana_abierta(fecha,false) OR sisplan.ventana_abierta(fecha,true) THEN
            RAISE EXCEPTION 'El límite vencido no debe admitir entregas ni solicitudes';
        END IF;
    END $$;""")


def fuera_de_ventana(api, ruta, datos, periodo):
    sql(f"""UPDATE sisplan.calendario_trimestral c SET inicio_solicitudes=now()+interval '1 hour', limite_solicitudes=now()+interval '2 hours'
        FROM sisplan.calendario_aprobado a WHERE a.calendario_id=c.id AND a.periodo='{periodo}';""")
    api('05', ruta, 409, 'POST', datos)
    ventana_solicitudes(periodo, False)
    api('05', ruta, 409, 'POST', datos)
    ventana_solicitudes(periodo, True)


def ventana_solicitudes(periodo, abierta):
    """Abre o cierra la ventana de solicitudes del calendario aprobado del trimestre."""
    rango = ("now()-interval '1 day'", "now()+interval '1 day'") if abierta else ("now()-interval '2 days'", "now()-interval '1 day'")
    sql(f"""UPDATE sisplan.calendario_trimestral c SET inicio_solicitudes={rango[0]}, limite_solicitudes={rango[1]}
        FROM sisplan.calendario_aprobado a WHERE a.calendario_id=c.id AND a.periodo='{periodo}';""")
