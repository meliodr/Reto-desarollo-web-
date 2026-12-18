# Demostración de SISPLAN · guion de ensayo

Estado: guion preparado, recorrido completo NOT VERIFIED. Usar datos ficticios y cuentas distintas en un entorno de prueba. No contiene credenciales ni autoriza modificar la demo publicada.

## Historia y datos

La institución ficticia Horizonte prepara su estrategia y un POA anual. Tecnología programa tres instalaciones en T1. Declara tres, pero solo una queda verificada al cierre. Recursos Humanos prepara un producto diferente.

Para el ensayo, Planificación incorpora la segunda área al mismo expediente anual. Usar dos cuentas de Responsable, una por área, y comprobar que cada una ve su propio producto. Planificación debe ver ambos. Aprobar solo el de Tecnología y dejar el de Recursos Humanos en borrador. [La prueba HTTP](../tests/formulacion_multi_area_srs.py) cubre esa separación. El recorrido en pantalla y la consolidación de dos áreas aprobadas requieren ensayos propios.

Ensayar por separado al Superadministrador y al Administrador Institucional en [Accesos](auditoria/RF-006.md), y al Involucrado en un producto asignado de un POA de una sola área. La prueba general de F0 incluye al Comité Estratégico y deja al Involucrado fuera del recorrido. Registrar los nueve roles de RF-050 en la [matriz de aceptación](AUDITORIA-ACEPTACION-2026-12-15.md).

## Recorrido de 15 minutos

| Tiempo | Cuenta | Acción | Qué debe verse | Evidencia |
|---|---|---|---|---|
| 0–2 min | Analista | Abrir el tablero y acceder a PEI y POA | Nombre de institución, módulos y expedientes correctos | Captura y commit |
| 2–4 min | Analista | Consultar una versión publicada y su objetivo | Versión identificable y trazabilidad | URL y versión |
| 4–6 min | Dos Responsables y Analista | Abrir el mismo POA por área y después consultar ambas fichas como Analista | Cada Responsable ve su producto y el Analista ve ambos | ID del POA, áreas y productos |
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
