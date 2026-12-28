"""Pruebas dirigidas para la vista previa de saldo en continuidad."""

from decimal import Decimal


def comprobar_saldo_continuidad(api, path, producto):
    datos = dict(
        productoId=producto, periodo="2002-01-01", ejecucion="Parcial",
        completadas="Dos casos declarados en revisión", pendientes="Casos sin atender",
        metas="0.45 unidades", evidencias="Actas primera y segunda",
        motivo="Extender atención", respaldo="Resolución de prueba",
    )
    ruta = path + "/continuidades/saldo-continuidad"
    antes = api("05", path + "/continuidades", 200)[0]
    api("06", ruta, 403, "POST", {"productoId": producto})
    api("05", ruta, 404, "POST", {"productoId": "00000000-0000-4000-8000-000000000000"})
    vista, _ = api("05", ruta, 200, "POST", {"productoId": producto})
    actividades = vista["saldoPorActividad"]
    assert actividades
    elegibles = []
    for a in actividades:
        assert a["estadoSaldo"] in ("sin_datos", "verificado")
        if a["estadoSaldo"] == "sin_datos":
            assert all(a[k] is None for k in ("programado", "reconocido", "reservado", "saldoVerificado"))
        else:
            assert all(a[k] is not None for k in ("programado", "reconocido", "reservado"))
            if a["regla"] == "acumulativa":
                assert Decimal(str(a["saldoVerificado"])) == max(
                    Decimal(0), Decimal(str(a["programado"])) - Decimal(str(a["reconocido"])) - Decimal(str(a["reservado"]))
                )
                elegibles.append(a)
            else:
                assert a["saldoVerificado"] is None
    if elegibles:
        actividad = elegibles[0]
        distribucion = [{"actividadId": actividad["actividadId"], "meses": [0] * 12}]
        api("05", path + "/continuidades", 422, "POST", {
            **datos, "distribucionMensual": distribucion, "confirmarDistribucion": False,
        })
        api("05", path + "/continuidades", 422, "POST", {
            **datos, "distribucionMensual": [{"actividadId": actividad["actividadId"], "meses": [0] * 11}],
            "confirmarDistribucion": True,
        })
        excesiva = [{"actividadId": actividad["actividadId"], "meses": [actividad["saldoVerificado"] + 1] + [0] * 11}]
        api("05", path + "/continuidades", 409, "POST", {
            **datos, "distribucionMensual": excesiva, "confirmarDistribucion": True,
        })
    despues = api("05", path + "/continuidades", 200)[0]
    assert despues == antes, "La vista previa o una validación no debe crear expedientes."
    print("RF054: vista previa de saldo distingue ausencia, cero y reservado; sin mutar origen ni crear expediente.")
