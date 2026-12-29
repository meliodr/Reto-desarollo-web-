"""RF-004 y RF-008. Ensayo HTTP sobre el entorno F0 desechable con ambos módulos."""
import argparse
import json
from pathlib import Path
from uuid import uuid4

from f0_smoke import B, AREA_1
from f2_f3_avance import requests

C = "00000000-0000-4000-8000-000000000003"
INSTITUCIONES = "/administracion/instituciones"
CATALOGOS = "/administracion/catalogos"


def instituciones(api):
    api("02", INSTITUCIONES, 403)
    configuracion = api("01", INSTITUCIONES, 200)[0]
    assert {"id": C, "nombre": "Instituto Valle"} in configuracion["disponibles"]
    original = configuracion["actual"]
    alta = dict(id=C, activa=False, pei=True, poa=False, revision=0, suspendida=False,
                zona="America/Santo_Domingo", desde=None, hasta=None, motivo="Iniciar registro")
    api("02", INSTITUCIONES, 403, "POST", alta)
    api("01", INSTITUCIONES, 409, "POST", dict(alta, id=str(uuid4())))
    api("01", INSTITUCIONES, 422, "POST", dict(alta, zona="Inexistente"))
    api("01", INSTITUCIONES, 422, "POST", dict(alta, desde="2028-01-02", hasta="2028-01-01"))
    creada = api("01", INSTITUCIONES, 201, "POST", alta)[0]
    api("01", INSTITUCIONES, 409, "POST", alta)
    api("01", INSTITUCIONES, 403, "PUT", dict(alta, revision=creada["revision"]))
    api("02", "/sesion", 403, institution=C)
    for cambio, vigente in [({"hasta": "2000-01-01"}, False), ({"desde": "2399-01-01"}, False),
                            ({"suspendida": True}, False), ({}, True)]:
        renovacion = dict(alta, revision=creada["revision"], activa=True, motivo="Renovar suscripción", **cambio)
        creada = api("01", INSTITUCIONES, 200, "PUT", renovacion, institution=C)[0]
        api("01", INSTITUCIONES, 409, "PUT", renovacion, institution=C)
        verificada = api("01", INSTITUCIONES, 200, institution=C)[0]["actual"]
        assert verificada["vigente"] is vigente and verificada["revision"] == creada["revision"]
        api("02", "/sesion", 200 if vigente else 403, institution=C)
    assert api("02", "/organizacion", 200, institution=C)[0]["unidadesMedida"] == []
    api("04", "/sesion", 403, institution=C)
    assert api("01", INSTITUCIONES, 200)[0]["actual"] == original
    ajuste = {k: original[k] for k in alta}
    modificada = api("01", INSTITUCIONES, 200, "PUT", dict(ajuste, poa=False, motivo="Solo PEI"))[0]
    try:
        api("04", "/poas", 403)
        api("04", "/peis", 200)
        api("10", "/poas", 200, institution=B)
    finally:
        api("01", INSTITUCIONES, 200, "PUT", dict(ajuste, revision=modificada["revision"], motivo="Restituir POA"))
    api("04", "/poas", 200)
    cambios = [e for e in api("07", "/auditoria", 200)[0] if e["entidad"] == "institucion"]
    assert len(cambios) >= 2 and cambios[0]["accion"] == "UPDATE"
    assert cambios[0]["sujeto"] == api("01", "/sesion", 200)[0]["actor"]["sujeto"] and cambios[0]["fecha"]
    detalle = api("07", f"/auditoria/{cambios[0]['id']}", 200)[0]
    assert detalle["poa_habilitado"] == {"anterior": False, "nuevo": True}
    print("RF-004 comprobado con alta desde la fuente, vigencia, renovación, módulos y aislamiento.")


def catalogos(api):
    api("04", CATALOGOS, 403)
    unidad = dict(tipo="unidad", codigo="brigada", nombre="Brigada", valor=None, activo=True,
                  revision=0, motivo="Medir brigadas de campo")
    api("01", CATALOGOS, 403, "POST", unidad)
    api("02", CATALOGOS, 422, "POST", dict(unidad, codigo="NO VÁLIDO"))

    def tramitar(propuesta, aprobar):
        pendiente = api("02", CATALOGOS, 201, "POST", propuesta)[0]
        def en_bandeja(actor):
            return any(item["ruta"] == "/gestion-institucional" and item["id"] == pendiente["id"]
                       for item in api(actor, "/bandeja", 200)[0])

        assert en_bandeja("03") and not en_bandeja("01")
        api("02", CATALOGOS, 409, "POST", propuesta)
        ruta = CATALOGOS + "/" + pendiente["id"]
        consulta = dict(comentario="Consulta a Planificación")
        decision = dict(comentario="Validación del catálogo", aprobar=aprobar)
        api("02", ruta + "/consulta", 403, "POST", consulta)
        api("01", ruta + "/decision", 409, "POST", decision)
        api("03", ruta + "/consulta", 200, "POST", consulta)
        assert en_bandeja("01") and not en_bandeja("03")
        api("03", ruta + "/consulta", 409, "POST", consulta)
        api("03", ruta + "/decision", 403, "POST", decision)
        api("01", ruta + "/decision", 409, "POST", decision, institution=C)
        api("01", ruta + "/decision", 200, "POST", decision)
        assert not en_bandeja("01")
        api("01", ruta + "/decision", 409, "POST", decision)
        historia = api("07", CATALOGOS, 200)[0]["solicitudes"]
        acta = next(s for s in historia if s["id"] == pendiente["id"])
        assert acta["estado"] == ("aprobada" if aprobar else "rechazada")
        assert len({acta["solicitante"], acta["consultor"], acta["decisor"]}) == 3
        assert all(acta[k] for k in ("consulta", "decision", "creadaEn", "consultadaEn", "decididaEn"))
        return acta

    tramitar(unidad, True)
    tramitar(dict(unidad, tipo="insumo", codigo="papel", nombre="Papel"), False)
    tramitar(dict(unidad, tipo="parametro", codigo="umbral", nombre="Umbral", valor="75"), True)
    activos = api("04", "/catalogos-vigentes", 200)[0]
    assert any(v["codigo"] == "umbral" and v["valor"] == "75" for v in activos)
    assert all(v["codigo"] != "papel" for v in activos)
    assert all(v["codigo"] != "brigada" for v in api("10", "/catalogos-vigentes", 200, institution=B)[0])
    assert any(v["codigo"] == "brigada" for v in api("04", "/organizacion", 200)[0]["unidadesMedida"])
    plan = api("05", "/poas", 201, "POST", {"anio": 2398, "dependenciaId": AREA_1})[0]
    ruta = "/poas/" + plan["id"]
    datos, cabeceras = api("05", ruta + "/programacion", 200)
    producto, cabeceras = api("05", ruta + "/productos", 201, "POST", {"nombre": "Operativo"}, cabeceras["ETag"])
    actividad = dict(productoId=producto["id"], nombre="Visita", unidad="brigada", meta="1",
                     meses=["1"] + [None] * 11, responsable=datos["responsables"][0],
                     inicio="2398-01-01", fin="2398-12-31")
    _, cabeceras = api("05", ruta + f"/actividades/{uuid4()}", 200, "PUT", actividad, cabeceras["ETag"])
    baja = tramitar(dict(unidad, revision=1, activo=False, motivo="Fin del operativo"), True)
    assert baja["anterior"]["activo"] and baja["anterior"]["nombre"] == unidad["nombre"]
    assert all(v["codigo"] != "brigada" for v in api("04", "/organizacion", 200)[0]["unidadesMedida"])
    assert all(v["codigo"] != "brigada" for v in api("04", "/catalogos-vigentes", 200)[0])
    api("05", ruta + f"/actividades/{uuid4()}", 422, "PUT", actividad, cabeceras["ETag"])
    assert api("05", ruta + "/programacion", 200)[0]["actividades"][0]["unidad"] == "brigada"
    print("RF-008 comprobado con consulta, aprobación, rechazo, uso histórico y bloqueo de bajas.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tokens")
    parser.add_argument("--base", default="http://127.0.0.1:5080/api/v1")
    args = parser.parse_args()
    if not args.base.startswith("http://127.0.0.1:"):
        parser.error("Usa la API de prueba local.")
    api = requests(args.base, json.loads(Path(args.tokens).read_text(encoding="utf8")))
    instituciones(api)
    catalogos(api)
    ruta = INSTITUCIONES + '/generica'
    admin = api('01', INSTITUCIONES, 200)[0]['administradores'][0]['sujeto']
    alta = dict(nombre='Zona de ensayo', administrador=admin, areas=['Planificación', 'Finanzas'])
    api('02', ruta, 403, 'POST', alta)
    api('01', ruta, 409, 'POST', dict(alta, administrador='no-elegible'))
    for areas in ([], ['  '], ['Finanzas', ' finanzas '], [None]):
        api('01', ruta, 422, 'POST', dict(alta, areas=areas))
    destino = api('01', ruta, 201, 'POST', alta)[0]['id']
    api('01', ruta, 409, 'POST', dict(alta, nombre=' zona DE ensayo '))
    api('04', '/sesion', 403, institution=destino)
    assert api('02', '/administracion/accesos/miembros', 200, institution=destino)[0] == []
    org = api('02', '/organizacion', 200, institution=destino)[0]
    assert {a['nombre'] for a in org['dependencias']} == set(alta['areas'])
    assert api('01', INSTITUCIONES, 200, institution=destino)[0]['actual']['nombre'] == alta['nombre']
    print('Alta genérica: administrador existente, áreas y aislamiento sin perfiles copiados.')
