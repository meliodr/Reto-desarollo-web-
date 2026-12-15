# Demostración de SISPLAN · guion de ensayo

Estado: guion preparado, recorrido completo NOT VERIFIED. Usar datos ficticios y cuentas distintas en un entorno de prueba. No contiene credenciales ni autoriza modificar la demo publicada.

## Historia y datos

La institución ficticia Horizonte prepara su estrategia y un POA anual. Tecnología programa tres instalaciones en T1. Declara tres, pero solo una queda verificada al cierre. Recursos Humanos prepara un producto diferente.

La independencia de Tecnología y Recursos Humanos dentro del mismo POA es una condición de aceptación pendiente (RF-002/009/018/026). Hasta que exista ese soporte, presentar esa parte como escenario objetivo. No simular dos áreas creando dos POA del mismo año ni presentar dos instituciones como si fueran departamentos.

## Recorrido de 15 minutos

| Tiempo | Cuenta | Acción | Qué debe verse | Evidencia |
|---|---|---|---|---|
| 0–2 min | Analista | Abrir el tablero y acceder a PEI y POA | Nombre de institución, módulos y expedientes correctos | Captura y commit |
| 2–4 min | Analista | Consultar una versión publicada y su objetivo | Versión identificable y trazabilidad | URL y versión |
| 4–6 min | Responsable | Mostrar un producto completo y otro en borrador | El borrador no se incorpora por aprobar el primero | Versiones y composición |
| 6–8 min | Director de Área, Planificación, Autoridad | Revisar producto, decidir composición y publicar | Aprobación y publicación son actos distintos | Historial y actores |
| 8–10 min | Responsable | Registrar avance y evidencia | Declaración no equivale a verificación | Registro y soporte |
| 10–12 min | Director de Área y Planificación | Revisar soportes y cerrar trimestre | 3 declaradas, 1 verificada, rojo y acción correctiva | Cierre original |
| 12–14 min | Planificación | Resolver soporte pendiente después del cierre | Regularización al origen, cierre original intacto | Comparación antes/después |
| 14–15 min | Auditor | Consultar informe, expediente y trazas | Mismos resultados por ámbito; escritura denegada | Consulta y rechazo |

## Ensayos negativos obligatorios

- Otra área o institución no puede leer ni modificar recursos ajenos.
- Una versión obsoleta se rechaza sin perder la propuesta.
- Una solicitud fuera de ventana se rechaza; recuperar un borrador no la envía.
- Dos soportes del mismo avance no duplican su valor.
- Una segunda confirmación no duplica productos ni regularizaciones.

## Registro de ensayo

Por paso guardar: fecha, commit, rol, datos iniciales, esperado, observado, PASS/FAIL/NOT VERIFIED y evidencia. La guía no acredita un ensayo ejecutado. Las cuentas y ventanas deben prepararse por el procedimiento autorizado del entorno; no alterar el reloj ni cierres oficiales.

## Presentación al profesor · esquema de seis diapositivas

1. Problema: conectar lo prometido, lo ejecutado y lo verificado.
2. Recorrido PEI → producto → actividad → evidencia; módulos autónomos o vinculados.
3. Responsabilidades y separación entre aprobar y publicar.
4. Ejemplo 3 declaradas / 1 verificada y regularización histórica.
5. Evidencia: pruebas reproducibles, capturas, commit y límites de cobertura.
6. Pendientes: varias áreas, administración y aceptación individual del SRS.

No presentar el conteo de pruebas ni los 27 estados «Hecho» como porcentaje final de aceptación. La matriz individual está en [Auditoría de aceptación](AUDITORIA-ACEPTACION-2026-12-15.md).
