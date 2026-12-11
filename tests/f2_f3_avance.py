"""Recorridos HTTP del primer corte de F2 y F3 con el otro módulo deshabilitado."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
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
    for year, budget in ((2312, None), (2313, "0.00"), (2315, "12.50")):
        create = {"anio": year}
        if year != 2312:
            create["dependenciaId"] = AREA_1
        if budget is not None:
            create["presupuestoReferencia"] = budget
        if year == 2312:
            actor = "04"
        else:
            actor = "05"
        poa, _ = api(actor, "/poas", 201, "POST", create)
        assert poa["peiId"] is None and poa["presupuestoReferencia"] == budget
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
        transition("enviar", actor, tag, 409)
        api(actor, path + "/productos", 428, "POST", {"nombre": "Producto de prueba"})
        product, head = api(actor, path + "/productos", 201, "POST", {"nombre": "Producto de prueba"}, tag)
        api(actor, path + "/productos", 412, "POST", {"nombre": "Producto obsoleto"}, tag)
        tag = head["ETag"]
        transition("enviar", actor, tag, 409)
        activity_id = str(uuid4())
        activity_path = path + f"/actividades/{activity_id}"
        meta = {2312: "100", 2313: "3", 2315: "2.4500"}[year]
        activity = {"productoId": product["id"], "nombre": "Actividad de prueba", "meta": meta,
                    "unidad": "unidad", "responsable": data["responsables"][0],
                    "inicio": f"{year}-01-01", "fin": f"{year}-12-31"}
        api(actor, activity_path, 422, "PUT", dict(activity, fin=f"{year + 1}-01-01"), tag)
        api(actor, activity_path, 422, "PUT", dict(activity, meta="0.00001"), tag)
        api(actor, activity_path, 400, "PUT", dict(activity, productoId="producto-invalido"), tag)
        api(actor, activity_path, 404, "PUT", dict(activity, productoId=str(uuid4())), tag)
        invalid = dict(activity["responsable"], sujeto="30000000-0000-4000-8000-000000000012")
        api(actor, activity_path, 422, "PUT", dict(activity, responsable=invalid), tag)
        _, head = api(actor, activity_path, 200, "PUT", activity, tag)
        avance_path = activity_path + f"/avances/{uuid4()}"
        avance = {"fecha": f"{year}-03-01", "cantidad": "75" if year == 2312 else "1.25"}
        if year != 2312:
            avance["evidenciaUrl"] = "https://example.org/acta-marzo"
        api("05", avance_path, 409, "PUT", avance)
        tag = head["ETag"]
        api("07", path + "/transiciones", 403, "POST", {"accion": "enviar"}, tag)
        found, _ = api("06", path + "/programacion", 200)
        assert found["actividades"][0]["meta"] == f"{Decimal(meta):.4f}"
        seguimiento = path + "/seguimiento"
        assert api("07", seguimiento, 200)[0] == []
        api("07", path + "/informe.xlsx", 409)

        def resultado(id=activity_id):
            return next(row for row in api("07", seguimiento, 200)[0] if row["actividadId"] == id)

        if year == 2312:
            zero_id, rate_id = str(uuid4()), str(uuid4())
            for id, fields in ((zero_id, {"meta": "0"}), (rate_id, {"unidad": "porcentaje"})):
                _, head = api(actor, path + f"/actividades/{id}", 200, "PUT", dict(activity, **fields), tag)
                tag = head["ETag"]

        if year == 2312:
            def concurrent():
                req = Request(base + path + "/transiciones", method="POST", data=b'{"accion":"enviar"}',
                              headers={"Authorization": f"Bearer {tokens[actor]}", "X-Institucion-Id": A,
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
            _, tag = transition("enviar", actor, tag)
        transition("aprobar", "08", tag, 409)
        transition("devolver", "06", tag, 422)
        _, tag = transition("devolver", "06", tag, reason="Verificar el objetivo operativo.")
        _, head = api(actor, activity_path, 200, "PUT", dict(activity, nombre="Actividad corregida"), tag)
        _, tag = transition("enviar", actor, head["ETag"])
        _, tag = transition("aprobar_area", "06", tag)
        _, tag = transition("consolidar", "03", tag)
        _, tag = transition("aprobar", "08", tag)
        official, tag = transition("publicar", "03", tag)
        assert official["estado"] == "publicado"
        api(actor, activity_path, 409, "PUT", activity, tag)
        saved, _ = api("07", path + "/programacion", 200)
        assert saved["actividadesAsignadas"] == []
        assert api("07", path + "/avances", 200)[0] == []
        api("10", seguimiento, 404, institution=B)
        api("10", path + "/informe.xlsx", 404, institution=B)
        api("12", seguimiento, 404)
        api("12", path + "/informe.xlsx", 404)
        pendiente = {"actividadId": activity_id, "estado": "pendiente", "ejecutado": None, "cumplimiento": None}
        assert resultado() == pendiente
        api("10", path + "/avances", 404, institution=B)
        api("07", avance_path, 403, "PUT", avance)
        api("12", avance_path, 404, "PUT", avance)
        api("05", avance_path, 422, "PUT", dict(avance, fecha=f"{year + 1}-01-01"))
        api("05", avance_path, 422, "PUT", dict(avance, cantidad="-2"))
        api("05", avance_path, 422, "PUT", dict(avance, evidenciaUrl="http://example.org/acta"))
        first, _ = api("05", avance_path, 201, "PUT", avance)
        assert api("05", avance_path, 200, "PUT", avance)[0] == first
        assert resultado() == pendiente
        api("05", avance_path, 409, "PUT", dict(avance, cantidad="1.5"))
        api("05", avance_path, 409, "PUT", dict(avance, evidenciaUrl="https://example.org/otra-acta"))
        assert first["evidenciaUrl"] == avance.get("evidenciaUrl")
        own, _ = api("05", path + "/programacion", 200)
        asignadas = {activity_id}
        if year == 2312:
            asignadas.update((zero_id, rate_id))
        assert set(own["actividadesAsignadas"]) == asignadas
        assert api("05", path + "/avances", 200)[0] == [first] and first["cantidad"] == f"{Decimal(avance['cantidad']):.4f}"
        assert api("07", path + "/avances", 200)[0] == [first]
        correction_path = activity_path + f"/avances/{uuid4()}"
        correction = dict(avance, corrigeAvanceId=first["id"], cantidad="2" if year == 2313 else "0",
                          evidenciaUrl="https://example.org/acta-corregida")
        api("05", correction_path, 409, "PUT", correction)
        review = avance_path + "/revision"
        api("05", review, 403, "PUT", {"estado": "validado"})
        api("06", review, 422, "PUT", {"estado": "observado"})
        decision = {"estado": "validado"} if year == 2312 else {"estado": "observado", "motivo": "Revisar la cantidad."}
        api("06", review, 200, "PUT", decision)
        api("06", review, 200, "PUT", decision)
        api("06", review, 409, "PUT", {"estado": "observado", "motivo": "Decisión distinta."})
        revised = api("07", path + "/avances", 200)[0]
        assert revised == [dict(first, estado=decision["estado"], motivo=decision.get("motivo"))]
        assert api("05", avance_path, 200, "PUT", avance)[0] == revised[0]

        if decision["estado"] == "observado":
            assert resultado() == pendiente
            corrected, _ = api("05", correction_path, 201, "PUT", correction)
            assert corrected["estado"] == "pendiente" and corrected["corrigeAvanceId"] == first["id"]
            assert resultado() == pendiente
            assert api("05", correction_path, 200, "PUT", correction)[0] == corrected
            api("05", activity_path + f"/avances/{uuid4()}", 409, "PUT", correction)
            api("06", correction_path + "/revision", 200, "PUT", {"estado": "validado"})
            history = {row["id"]: row for row in api("07", path + "/avances", 200)[0]}
            assert history[first["id"]] == revised[0]
            assert history[corrected["id"]] == dict(corrected, estado="validado")
            expected = {"ejecutado": "2.0000", "cumplimiento": "66.66"} if year == 2313 else {
                "ejecutado": "0.0000", "cumplimiento": "0.00"
            }
            assert resultado() == dict(pendiente, estado="calculado", **expected)
        else:
            api("05", correction_path, 409, "PUT", correction)
            assert resultado() == dict(pendiente, estado="calculado", ejecutado="75.0000", cumplimiento="75.00")
            assert resultado(zero_id) == dict(pendiente, actividadId=zero_id, estado="sin_base")
            assert resultado(rate_id) == dict(pendiente, actividadId=rate_id, estado="metodo_pendiente")
            for id, cantidad in ((activity_id, "50"), (rate_id, "45")):
                extra = path + f"/actividades/{id}/avances/{uuid4()}"
                api("05", extra, 201, "PUT", dict(avance, cantidad=cantidad))
                api("06", extra + "/revision", 200, "PUT", {"estado": "validado"})
            assert resultado() == dict(pendiente, estado="calculado", ejecutado="125.0000", cumplimiento="125.00")
            assert resultado(rate_id) == dict(pendiente, actividadId=rate_id, estado="metodo_pendiente")
        assert saved["plan"]["estado"] == "publicado"
        assert any(a["id"] == activity_id and a["nombre"] == "Actividad corregida" for a in saved["actividades"])
        assert [e["accion"] for e in saved["historial"]] == [
            "publicar", "aprobar", "consolidar", "aprobar_area", "enviar", "devolver", "enviar",
        ]
        assert saved["historial"][5]["motivo"] == "Verificar el objetivo operativo."
        listed = next(row for row in api("07", "/poas", 200)[0] if row["id"] == poa["id"])
        assert listed["presupuestoReferencia"] == budget and listed["estado"] == "publicado"

    path = f"/poas/{other['id']}/programacion"
    assert api("12", path, 200)[0]["plan"]["estado"] == "borrador"
    print("F2: tres POA autónomos publicados; permisos, corrección, concurrencia, auditoría y presupuesto comprobados.")


def test_pei(api):
    api("04", "/poas", 403)
    draft, headers = api("04", "/peis", 201, "POST", {
        "nombre": "PEI de seguimiento F3", "tipo": "ordinario", "fechaInicio": "2320-02-15",
        "fechaFin": "2323-11-30", "mision": "Atender solicitudes.",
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
        ("Variación", "Anual", "unidad", "ascendente", 20, "variacion_porcentual", 40),
    ]
    ids = {}
    for name, frequency, unit, direction, target, method, baseline in spec:
        indicator, _ = api("04", indicators, 201, "POST", {
            "nombre": name, "formula": "Método del indicador de prueba.", "unidad": unit, "frecuencia": frequency,
            "sentido": direction, "meta": target, "metodoCalculo": method, "lineaBase": baseline,
        })
        ids[name] = indicator["id"]
    tag = headers["ETag"]
    for action, actor in (("enviar", "04"), ("revisar", "03"), ("validar_comite", "09"),
                          ("aprobar", "08"), ("publicar", "03")):
        _, headers = api(actor, version + "/transiciones", 200, "POST", {"accion": action}, tag)
        tag = headers["ETag"]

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
    review(first, "observada", 422)
    review(first, "observada", reason="Actualiza la evidencia.")
    quantity = log("Cantidad", "2320-02-29", 75, "unidad")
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
    assert rows[first["id"]]["estado"] == "observada" and rows[first["id"]]["motivoRevision"] == "Actualiza la evidencia."
    assert rows[quantity["id"]]["cumplimientoPorcentual"] == "75"
    assert rows[proportion["id"]]["valorCalculado"] == "90" and rows[proportion["id"]]["cumple"]
    assert rows[empty_proportion["id"]]["valorCalculado"] is None
    assert rows[good["id"]]["cumple"] and not rows[bad["id"]]["cumple"]
    assert rows[empty["id"]]["cumplimientoPorcentual"] is None
    assert rows[variation["id"]]["valorCalculado"] == "25"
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
        test_poa(api, args.base, tokens)
    else:
        test_pei(api)


if __name__ == "__main__":
    main()
