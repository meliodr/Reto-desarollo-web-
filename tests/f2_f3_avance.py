"""Recorridos HTTP del primer corte de F2 y F3 con el otro módulo deshabilitado."""

import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from f0_smoke import A, B, AREA_1
from flujo_smoke import call


def requests(base, tokens):
    def api(actor, path, status, method="GET", data=None, etag=None, institution=A):
        return call(base, path, status, method, data, tokens[actor], etag, institution)
    return api


def test_poa(api, base, tokens):
    api("04", "/peis", 403)
    other, _ = api("12", "/poas", 201, "POST", {"anio": 2314})
    api("06", f"/poas/{other['id']}/programacion", 404)
    borrador, _ = api("05", "/poas", 201, "POST", {"anio": 2347, "dependenciaId": AREA_1})
    borrador_path = f"/poas/{borrador['id']}"
    revision = api("05", borrador_path + "/programacion", 200)[1]["ETag"]
    api("07", borrador_path, 403, "DELETE", etag=revision)
    api("12", borrador_path, 404, "DELETE", etag=revision)
    api("05", borrador_path, 428, "DELETE")
    api("05", borrador_path, 204, "DELETE", etag=revision)
    api("05", borrador_path + "/programacion", 404)
    for year in (2312, 2313, 2315, 2006):
        create = {"anio": year}
        if year != 2312:
            create["dependenciaId"] = AREA_1
        if year == 2312:
            actor = "04"
        else:
            actor = "05"
        poa, _ = api(actor, "/poas", 201, "POST", create)
        assert poa["peiId"] is None and poa["presupuestoReferencia"] is None
        path = f"/poas/{poa['id']}"
        if year == 2312:
            # Un POA institucional existente puede recibir una dependencia antes de programar.
            api("06", path + "/programacion", 404)
            api("04", path + "/dependencia", 200, "PUT", {"dependenciaId": AREA_1},
                api("04", path + "/programacion", 200)[1]["ETag"])
        data, headers = api(actor, path + "/programacion", 200)
        tag = headers["ETag"]
        assert data["plan"]["estado"] == "borrador" and len(data["responsables"]) == 1

        def transition(action, who, tag, status=200, reason=None):
            result, head = api(who, path + "/transiciones", status, "POST",
                               {"accion": action, "motivo": reason}, tag)
            return result, head.get("ETag")

        api("12", path + "/programacion", 404)
        api("10", path + "/programacion", 404, institution=B)
        transition("publicar", "03", tag, 409)
        transition("enviar", actor, tag, 403 if actor != "05" else 422)
        api(actor, path + "/productos", 428, "POST", {"nombre": "Producto de prueba"})
        product, head = api(actor, path + "/productos", 201, "POST", {"nombre": "Producto de prueba"}, tag)
        api(actor, path + "/productos", 412, "POST", {"nombre": "Producto obsoleto"}, tag)
        tag = head["ETag"]
        api(actor, path, 409, "DELETE", etag=tag)
        transition("enviar", actor, tag, 403 if actor != "05" else 422)
        activity_path = path + f"/actividades/{uuid4()}"
        activity = {"productoId": product["id"], "nombre": "Actividad de prueba", "meta": "2.4500",
                    "unidad": "unidad", "meses": ["0", None, "2.45"] + [None] * 9, "responsable": data["responsables"][0],
                    "inicio": f"{year}-01-01", "fin": f"{year}-12-31"}
        api(actor, activity_path, 422, "PUT", dict(activity, fin=f"{year + 1}-01-01"), tag)
        api(actor, activity_path, 422, "PUT", dict(activity, meta="0.00001"), tag)
        api(actor, activity_path, 422, "PUT", dict(activity, inicio=f"{year}-02-01"), tag)
        api(actor, activity_path, 400, "PUT", dict(activity, productoId="producto-invalido"), tag)
        api(actor, activity_path, 404, "PUT", dict(activity, productoId=str(uuid4())), tag)
        invalid = dict(activity["responsable"], sujeto="30000000-0000-4000-8000-000000000012")
        api(actor, activity_path, 422, "PUT", dict(activity, responsable=invalid), tag)
        cobertura = dict(activity, regla="valor_final", meta="80", meses=["70", None, "80"] + [None] * 9)
        api(actor, activity_path, 422, "PUT", dict(cobertura, regla="acumulativa"), tag)
        api(actor, activity_path, 422, "PUT", dict(cobertura, meta="150"), tag)
        _, head = api(actor, activity_path, 200, "PUT", cobertura, tag)
        leida, _ = api(actor, path + "/programacion", 200)
        assert leida["actividades"][0]["regla"] == "valor_final"
        tag = head["ETag"]
        _, head = api(actor, activity_path, 200, "PUT", activity, tag)
        tag = head["ETag"]
        api("07", path + "/transiciones", 403, "POST", {"accion": "enviar"}, tag)
        found, _ = api("06", path + "/programacion", 200)
        assert found["actividades"][0]["meta"] == "2.4500"
        assert found["actividades"][0]["meses"] == ["0", None, "2.45"] + [None] * 9

        ficha_producto = path + '/productos/' + product['id']
        flujo = ficha_producto + '/transiciones'
        errores, _ = api(actor, flujo, 422, 'POST', {'accion': 'remitir'}, tag)
        assert {'descripcion', 'responsablePrincipal'} <= set(errores['errors'])
        sin_remitir, sin_cambio = api(actor, path + '/programacion', 200)
        assert sin_cambio['ETag'] == tag and sin_remitir['productos'][0]['estado'] == 'borrador'
        ficha = {'nombre': product['nombre'], 'descripcion': 'Programa de formación',
                 'responsablePrincipal': data['responsables'][0]}
        api(actor, ficha_producto, 422, 'PUT', dict(ficha, responsablePrincipal=invalid), tag)
        ficha_guardada, h = api(actor, ficha_producto, 200, 'PUT', ficha, tag)
        assert ficha_guardada['descripcion'] == ficha['descripcion']
        assert ficha_guardada['responsablePrincipal'] == ficha['responsablePrincipal']
        tag = h['ETag']
        flujo = path + '/productos/' + product['id'] + '/transiciones'
        def decidir(accion, quien, revision, motivo=None, status=200):
            return api(quien, flujo, status, 'POST', {'accion':accion,'motivo':motivo},revision)[1].get('ETag')
        errores, _ = api(actor, flujo, 422, 'POST', {'accion': 'remitir'}, tag)
        assert any(campo.endswith('.medioVerificacion') for campo in errores['errors'])
        activity['medioVerificacion'] = 'Acta de los talleres realizados'
        _, head = api(actor, activity_path, 200, 'PUT', activity, tag)
        tag = head['ETag']
        tag = decidir('remitir',actor,tag)
        decidir('observar','06',tag,status=422)
        tag = decidir('observar','06',tag,'Verificar el objetivo operativo.')
        _,head = api(actor, activity_path, 200, 'PUT', dict(activity,nombre='Actividad corregida', indicadorOperativo='Talleres impartidos',
                                                          medioVerificacion='Acta', tareas='Convocar\nImpartir'),tag)
        tag = decidir('remitir',actor,head['ETag']); tag = decidir('elevar','06',tag)
        tag = decidir('observar','03',tag,'Aclarar alcance de la medición.')
        tag = decidir('remitir',actor,tag); tag = decidir('elevar','06',tag); tag = decidir('aprobar_tecnico','03',tag)
        api(actor, ficha_producto, 409, 'PUT', ficha, tag)
        detalle, _ = api('03', path + '/programacion', 200)
        version = next(p['versionId'] for p in detalle['productos'] if p['id'] == product['id'])
        seleccion = {'accion': 'enviar', 'versiones': [version]}
        if year == 2312:
            rechazado, h = api(actor, path + '/productos', 201, 'POST', {'nombre': 'Producto rechazado'}, tag)
            _, h = api(actor, path + f'/actividades/{uuid4()}', 200, 'PUT',
                       dict(activity, productoId=rechazado['id'], nombre='Z actividad rechazada'), h['ETag'])
            url_rechazado = path + '/productos/' + rechazado['id'] + '/transiciones'
            from formulacion_srs import completar_ficha
            tag_rechazado = completar_ficha(api, path, rechazado['id'], actor)
            _, h = api(actor, url_rechazado, 200, 'POST', {'accion': 'remitir'}, tag_rechazado)
            _, h = api('06', url_rechazado, 200, 'POST', {'accion': 'rechazar', 'motivo': 'Fuera de alcance'}, h['ETag'])
            tag = h['ETag']
            historial = path + '/productos/' + rechazado['id'] + '/historial'
            for cuenta in ['05', '03', '07']:
                rechazo = api(cuenta, historial, 200)[0]['planificacion']['revisiones'][-1]
                assert rechazo['estado'] == 'rechazado' and rechazo['motivo'] == 'Fuera de alcance'
                assert rechazo['autor']['sujeto'].endswith('06') and rechazo['versionId'] is None
            api('12', historial, 404)
            api('03', path + '/transiciones', 403, 'POST',
                dict(seleccion, versiones=[version, rechazado['id']]), tag)
        if year == 2312:
            def concurrent():
                req = Request(base + path + "/transiciones", method="POST", data=json.dumps(seleccion).encode(),
                              headers={"Authorization": f"Bearer {tokens['05']}", "X-Institucion-Id": A,
                                       "Content-Type": "application/json", "If-Match": tag})
                try:
                    response = urlopen(req, timeout=15)
                except HTTPError as error:
                    response = error
                with response:
                    return response.status
            with ThreadPoolExecutor(max_workers=2) as pool:
                assert sorted(pool.map(lambda _: concurrent(), range(2))) == [200, 412]
            tag = api("06", path + "/programacion", 200)[1]["ETag"]
        else:
            _, head = api('05',path+'/transiciones',200,'POST',seleccion,tag);tag=head['ETag']
        transition('aprobar','08',tag,409)
        transition('devolver','06',tag,422)
        _,tag=transition('devolver','06',tag,reason='Verificar el objetivo operativo.')
        _,head=api('05',path+'/transiciones',200,'POST',seleccion,tag);tag=head['ETag']
        _,tag=transition('aprobar_area','06',tag)
        if year == 2312:
            aprobado, _ = api('07', path + '/programacion', 200)
            assert aprobado['plan']['estado'] == 'borrador'
            assert not any(c['poaVersion'] for c in aprobado['composiciones'])
            assert any(c['area'] and c['estado'] == 'aprobada' for c in aprobado['composiciones'])
            transition('publicar', '03', tag, 409)
            api('03', path + '/transiciones', 409, 'POST',
                {'accion': 'consolidar', 'versiones': [str(uuid4())]}, tag)
        _, tag = transition("consolidar", "03", tag)
        _, tag = transition("aprobar", "08", tag)
        official, tag = transition("publicar", "03", tag)
        assert official["estado"] == "publicado"
        api(actor, path, 409, "DELETE", etag=tag)
        api(actor, activity_path, 409, "PUT", activity, tag)
        saved, _ = api("07", path + "/programacion", 200)
        assert saved["plan"]["estado"] == "publicado"
        publicada = next(a for a in saved['actividades'] if a['id'] == activity_path.rsplit('/', 1)[-1])
        assert (publicada['nombre'], publicada['indicadorOperativo'], publicada['medioVerificacion'], publicada['tareas']) == (
            "Actividad corregida", "Talleres impartidos", "Acta", "Convocar\nImpartir")
        assert {c['versionId'] for c in saved['composiciones'] if c['poaVersion'] == 1} == {version}
        assert [e["accion"] for e in saved["historial"]] == [
            "publicar", "aprobar", "consolidar", "aprobar_area", "enviar", "devolver", "enviar",
        ]
        assert saved["historial"][5]["motivo"] == "Verificar el objetivo operativo."
        revisiones = api('07', path + '/productos/' + product['id'] + '/historial', 200)[0]['planificacion']['revisiones']
        assert [r['revision'] for r in revisiones] == list(range(1, 9))
        assert all(r['fecha'] and r['autor']['emisor'] for r in revisiones)
        assert [(r['autor']['sujeto'][-2:], r['motivo']) for r in revisiones if r['estado']=='observado'] == [
            ('06','Verificar el objetivo operativo.'), ('03','Aclarar alcance de la medición.')]
        assert revisiones[-1]['versionId'] == version and revisiones[-1]['version'] == 1
        listed = next(row for row in api("07", "/poas", 200)[0] if row["id"] == poa["id"])
        assert listed["presupuestoReferencia"] is None and listed["estado"] == "publicado"
        if year == 2312:
            from informe_poa_srs import comprobar as comprobar_informe
            comprobar_informe(api, year, product['id'], activity_path.rsplit('/', 1)[-1], activity['responsable']['sujeto'])
        if year==2315 and os.environ.get('SISPLAN_CI_DESECHABLE')=='1':
            from involucrado_srs import comprobar as comprobar_involucrado
            comprobar_involucrado(api,path,activity_path.rsplit('/',1)[1],version)
        if year == 2006 and os.environ.get('SISPLAN_CI_DESECHABLE') == '1':
            from reprogramacion_srs import resolver_tras_cierre
            resolver_tras_cierre(api, path, activity_path.rsplit('/',1)[1])
        if year==2313 and os.environ.get('SISPLAN_CI_DESECHABLE')=='1':
            from reprogramacion_srs import aplicar
            aplicar(api,path,activity_path.rsplit('/',1)[1])
            from evidencia_archivo_srs import comprobar_archivo
            matriz = os.environ.get('SISPLAN_MATRIZ_POA')
            comprobar_archivo(api,path,activity_path.rsplit('/',1)[1],Path(matriz) if matriz else None)

    path = f"/poas/{other['id']}/programacion"
    assert api("12", path, 200)[0]["plan"]["estado"] == "borrador"
    print("F2: tres POA autónomos publicados; permisos, corrección, concurrencia, auditoría y presupuesto comprobados.")


def publicar_indicadores(api, anio):
    draft, headers = api("04", "/peis", 201, "POST", {
        "nombre": "PEI de seguimiento F3", "tipo": "ordinario", "fechaInicio": f"{anio}-02-15",
        "fechaFin": f"{anio+3}-11-30", "mision": "Atender solicitudes.",
        "vision": "Mejorar la atención.", "valores": "Responsabilidad.",
    })
    version = f"/pei-versiones/{draft['versionId']}"
    follow = version + "/seguimiento"
    api("04", follow, 404)
    axes = f"/peis/{draft['id']}/ejes"
    axis, _ = api("04", axes, 201, "POST", {"nombre": "Atención institucional"})
    goals = f"{axes}/{axis['id']}/objetivos"
    goal, _ = api("04", goals, 201, "POST", {"codigo": "OE-F3", "nombre": "Ofrecer servicios",
                                            "descripcion": "Mejorar el servicio.",
                                            "resultadoEsperado": "Atención oportuna.",
                                            "lineaAccion": "Medir la atención."})
    indicators = f"{goals}/{goal['id']}/indicadores"
    spec = [
        ("Cantidad", "Mensual", "unidad", "ascendente", 100, "valor_directo", None),
        ("Proporción", "Trimestral", "porcentaje", "ascendente", 80, "valor_directo", None),
        ("Tiempo", "Semestral", "días", "descendente", 5, "valor_directo", None),
        ("Base cero", "Anual", "unidad", "ascendente", 0, "valor_directo", None),
        ("Variación", "Anual", "unidad", "ascendente", 10, "variacion_porcentual", 10),
    ]
    ids = {}
    for name, frequency, unit, direction, target, method, baseline in spec:
        fields = {
            "nombre": name, "formula": "Método del indicador de prueba.", "unidad": unit, "frecuencia": frequency,
            "sentido": direction, "meta": target, "metodoCalculo": method, "lineaBase": baseline,
        }
        indicator, _ = api("04", indicators, 201, "POST", fields)
        ids[name] = indicator["id"]
        detail = indicators + '/' + indicator['id']
        ficha, ficha_headers = api('04', detail, 200)
        expected = dict(fields, meta=str(target), lineaBase=None if baseline is None else str(baseline))
        assert {field: ficha[field] for field in expected} == expected
        assert ficha['revision'] == 1
        if name == 'Variación':
            # La medición debe usar la ficha corregida, no la configuración inicial
            # ni una revisión constante igual a uno.
            corregida = dict(fields, formula='(Valor - línea base) / línea base × 100', meta=20, lineaBase=40)
            api('04', detail, 200, 'PUT', corregida, ficha_headers['ETag'])
            ficha_corregida, ficha_headers = api('04', detail, 200)
            expected = dict(corregida, meta='20', lineaBase='40')
            assert {field: ficha_corregida[field] for field in expected} == expected
            assert ficha_corregida['revision'] == 2
            revision_variacion = ficha_headers['ETag']
    tag = headers["ETag"]
    for action, actor in (("enviar", "04"), ("revisar", "03"),
                          ("aprobar", "08"), ("publicar", "03")):
        _, headers = api(actor, version + "/transiciones", 200, "POST", {"accion": action}, tag)
        tag = headers["ETag"]
    ficha_variacion = indicators + '/' + ids['Variación']
    api('04', ficha_variacion, 409, 'PUT', dict(corregida, meta=999), revision_variacion)
    assert api('04', ficha_variacion, 200)[0] == ficha_corregida

    return draft['versionId'], axis['id'], goal['id'], ids


def test_pei(api):
    api("04", "/poas", 403)
    version_id, _, _, ids = publicar_indicadores(api, 2320)
    version = f"/pei-versiones/{version_id}"
    follow = version + '/seguimiento'

    def log(name, date, value, unit, denominator=None, status=201, who="04", **overrides):
        return api(who, follow + "/mediciones", status, "POST", {
            "indicadorId": ids[name], "periodo": date, "valor": value, "unidad": unit,
            "denominador": denominator, "evidenciaUrl": "https://example.org/acta",
            **overrides,
        })[0]

    def review(row, state="validada", status=200, reason=None):
        return api("03", f"{follow}/mediciones/{row['id']}/revision", status, "POST",
                   {"estado": state, "motivo": reason})

    log("Cantidad", "2320-02-14", 75, "unidad", status=422)
    log("Cantidad", "2320-02-15", 75, "litros", status=422)
    log("Cantidad", "2320-02-15", "75.00001", "unidad", status=422)
    log("Cantidad", "2320-02-15", 75, "unidad", status=422, evidenciaUrl="http://example.org/acta")
    log("Cantidad", "2320-02-15", 75, "unidad", status=403, who="07")
    first = log("Cantidad", "2320-02-15", 70, "unidad")
    assert (first["inicio"], first["fin"]) == ("2320-02-15", "2320-02-29")
    log("Cantidad", "2320-02-29", 75, "unidad", status=409)
    def en_bandeja(actor):
        return [t['accion'] for t in api(actor, '/bandeja', 200)[0] if t['id']==first['id']]
    assert en_bandeja('03')==['Validar medición'] and en_bandeja('04')==en_bandeja('07')==[]
    review(first, "observada", 422)
    review(first, "observada", reason="Actualiza la evidencia.")
    assert en_bandeja('03')==[] and en_bandeja('04')==['Consultar medición observada']
    quantity = log("Cantidad", "2320-02-29", 75, "unidad")
    assert en_bandeja('04')==[]
    proportion = log("Proporción", "2320-06-30", 45, "porcentaje", 50)
    empty_proportion = log("Proporción", "2320-07-01", 0, "porcentaje", 0)
    good = log("Tiempo", "2320-06-30", 4, "días")
    bad = log("Tiempo", "2320-07-01", 6, "días")
    empty = log("Base cero", "2323-11-30", 1, "unidad")
    variation = log("Variación", "2320-06-30", 50, "unidad")
    assert (proportion["inicio"], proportion["fin"]) == ("2320-04-01", "2320-06-30")
    assert (bad["inicio"], bad["fin"]) == ("2320-07-01", "2320-12-31")
    assert (empty["inicio"], empty["fin"]) == ("2323-01-01", "2323-11-30")
    for row in (quantity, proportion, empty_proportion, good, bad, empty, variation):
        review(row)
    review(quantity, status=409)
    api("10", follow, 404, institution=B)
    rows = {row["id"]: row for row in api("07", follow, 200)[0]}
    assert all(row['revisionFicha'] == (2 if row['indicadorId'] == ids['Variación'] else 1) for row in rows.values())
    assert rows[variation['id']]['indicadorId'] == ids['Variación']
    assert rows[first["id"]]["estado"] == "observada" and rows[first["id"]]["motivoRevision"] == "Actualiza la evidencia."
    assert rows[quantity["id"]]["cumplimientoPorcentual"] == "75"
    assert rows[proportion["id"]]["valorCalculado"] == "90" and rows[proportion["id"]]["cumple"]
    assert rows[empty_proportion["id"]]["valorCalculado"] is None
    assert rows[good["id"]]["cumple"] and not rows[bad["id"]]["cumple"]
    assert rows[empty["id"]]["cumplimientoPorcentual"] is None
    assert rows[variation["id"]]["valorCalculado"] == "25"
    assert rows[variation['id']]['meta'] == '20'
    from auditor_evidencia_pei_srs import comprobar as comprobar_auditor_pei
    comprobar_auditor_pei(api, follow, first['id'], ids['Cantidad'])
    print('RF012 PASS: ficha completa releída, cuatro frecuencias, revisión 2 y cálculo con base corregida; ficha publicada inmutable.')
    print("F3: cuatro frecuencias, límites, cálculos, observación, evidencia URL y aislamiento comprobados.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tokens", type=Path, required=True)
    parser.add_argument("--modulo", choices=("poa", "pei"), required=True)
    parser.add_argument("--base", default="http://127.0.0.1:5080/api/v1")
    args = parser.parse_args()
    tokens = json.loads(args.tokens.read_text())
    api = requests(args.base, tokens)
    if args.modulo == "poa":
        # La matriz Excel usa 2026 y la institución admite un único POA por año.
        if os.environ.get('SISPLAN_CI_DESECHABLE')=='1' and os.environ.get('SISPLAN_CASO')=='cierre-anticipado':
            from cierre_anticipado_srs import comprobar as comprobar_cierre_anticipado
            comprobar_cierre_anticipado(api)
            return
        from formulacion_autonoma_srs import comprobar as comprobar_formulacion_autonoma
        comprobar_formulacion_autonoma(api)
        from retirada_producto_srs import comprobar as comprobar_retirada
        comprobar_retirada(api)
        from producto_individual import comprobar
        comprobar(api)
        if os.environ.get('SISPLAN_CI_DESECHABLE')=='1':
            from semaforo_srs import comprobar_semaforo
            comprobar_semaforo(api)
            from ejecucion_multi_area_srs import comprobar as comprobar_ejecucion
            comprobar_ejecucion(api)
        test_poa(api, args.base, tokens)
        if os.environ.get('SISPLAN_CI_DESECHABLE')=='1':
            from incorporacion_srs import comprobar as comprobar_incorporacion
            comprobar_incorporacion(api)
            from aportes_pei_srs import comprobar as comprobar_aportes
            comprobar_aportes(api, publicar_indicadores)
            from participacion_srs import comprobar as comprobar_participacion
            comprobar_participacion(api, args.base, tokens["04"])
        if os.environ.get('SISPLAN_MATRIZ_POA'):
            from poa_excel_confirmacion import probar_archivo
            ruta_matriz = probar_archivo(api, args.base, tokens['04'], Path(os.environ['SISPLAN_MATRIZ_POA']))
            if os.environ.get('SISPLAN_CI_INTERNA')=='1':
                from alineacion_srs import comprobar as comprobar_alineacion
                comprobar_alineacion(api, ruta_matriz, args.base, tokens['04'], Path(os.environ['SISPLAN_MATRIZ_PEI']))
    else:
        test_pei(api)


if __name__ == "__main__":
    main()
