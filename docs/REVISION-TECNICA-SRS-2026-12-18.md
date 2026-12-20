# SISPLAN · Revisión técnica del 18 de diciembre de 2026

## Resultado de las correcciones en main

El cambio [`24bda61`](https://github.com/meliodr/Reto-desarollo-web-/commit/24bda61858aa01585073ec9c2b6ca8b89db12c3a) pasó [Actions 50366492867](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/50366492867). Se comprobaron las migraciones y los recorridos con PostgreSQL, Keycloak y Chromium. Angular pasó 130 pruebas en 33 archivos. El [inventario de ramas](REVISION-RAMAS-2026-12-18.md) registra las 32 eliminaciones y las tres ramas de trabajo conservadas.

| Hallazgo inicial | Resultado y prueba |
|---|---|
| Crítico · aislamiento | [Dos áreas publicadas](../tests/ejecucion_multi_area_srs.py) conservaron sus ámbitos en la ejecución, evidencias, saldos, tareas, regularización y cinco cierres. La cuenta de aplicación carece de lectura directa del JSON original. El Auditor conservó el consolidado íntegro. |
| Alto · porcentajes y totales | [Informe y cierre](../tests/semaforo_srs.py) clasificaron 69,996 como rojo y 89,996 como amarillo. Los límites 70 y 90, el sobrecumplimiento y la ausencia de datos quedaron cubiertos. |
| Alto · instituciones y accesos | Las [pruebas de acceso](../tests/acceso_aprobacion_srs.py) cubren autosolicitud, permisos, autoría y pendientes antiguos. [Chromium](../tests/instituciones_interfaz.py) recorrió directorio, paginación y propuesta, consulta y decisión de catálogo a 390 px. |
| Alto · planificación | [Participación e importación por área](../tests/participacion_multi_area_srs.py) cubre homónimos, conformidad entre unidades y reversión al fallar la última fila. El selector de modificación usa el área del producto. |
| Medio · cronología y consultas | [Revisiones](../tests/f2_f3_avance.py) registra dos devoluciones y un rechazo. El [informe histórico](../tests/historial_informe_srs.py) filtra por publicación y estado. Una versión explícita exige coincidencia de versión del POA y del producto. |
| Mantenimiento | La integración incluye al Involucrado y compara [OpenAPI](../contracts/verificar_f0.py) con el inventario `--rutas` de la API. Coinciden 94 rutas y 123 operaciones bajo `/api/v1`. |

Las fuentes institucionales de las pruebas son ficticias. [GAPS](GAPS.md) conserva las comprobaciones pendientes, incluidos los libros originales y el cotejo literal del PDF del SRS.

## Diagnóstico anterior a la corrección

**Base y alcance.** Revisión dirigida de [main `3e5d20ff`](https://github.com/meliodr/Reto-desarollo-web-/commit/3e5d20ff63f200a9444a4a7802f2f59dcbc9e6e4) y la [matriz local](GAPS.md). El PDF original del SRS v1.0 no estaba disponible. Se usaron los criterios transcritos por requisito y página en [AUDITORIA-SRS-V1.md](AUDITORIA-SRS-V1.md), la [guía de aceptación](ACEPTACION-SRS-V1.md) y las exclusiones del §1. Los 33 hechos y 29 parciales son el corte previo. Conviene reabrir RF-048 por el resultado reproducido y revisar RF-010, RF-029, RF-047 y RF-050 antes de certificar esas filas. No se volvió a auditar cada uno de los 62 RF.

## 1. Aislamiento entre áreas durante la ejecución

**Prioridad crítica · RF-010, RF-039, RF-050 y RF-058 · riesgo por inspección, pendiente de verificación HTTP.**

[La migración 0059](../backend/Migrations/0059_formulacion_poa_multi_area.sql) permite que varias áreas vean la misma cabecera anual y restringe productos y actividades por área. [AlcancePoa](../backend/AlcancePoa.cs) comprueba que la cabecera sea visible. Las políticas de lectura de [ejecución y cierre](../backend/Migrations/0019_ejecucion_cierre_regularizacion.sql) y [cierre anual](../backend/Migrations/0024_cierre_anual.sql) dependen del POA. En [ListAsync y cierre-anual](../backend/PoaEjecucionEndpoints.cs) se leen avances y resultados de cierre por expediente. No se aprecia un filtro equivalente por actividad en esos resultados, incluidos los documentos JSON consolidados.

[La prueba de alcance](../tests/alcance_srs.py) usa otra área sin acceso al expediente. [La prueba multiárea](../tests/formulacion_multi_area_srs.py) deja la segunda área en borrador. Ninguna acredita el caso de dos áreas con ejecución en una misma versión oficial.

**Prueba de aceptación en entorno desechable**

1. Inscribir dos áreas con un Responsable y un Director por área. En los [datos F0](../infra/postgres/fixtures-f0.sql) la cuenta 12 es Responsable de la segunda área. Preparar un Director adicional para ensayar ambas aprobaciones sin perder esa cuenta.
2. Publicar un producto de cada área en la misma versión y registrar avances y evidencias distinguibles. Comprobar la unión exacta de versiones por RF-026 y la exclusión de borradores.
3. Comparar programación, avances, soportes, decisiones, bandeja, contadores y cierres de cada área con la vista institucional autorizada. Verificar que cada rol solo vea y revise sus actividades. Repetir tras el cierre anual.
4. Si falla, aplicar el ámbito del producto en las consultas y políticas de ejecución. Para cierres, entregar una vista filtrada por ámbito que preserve el original inmutable. Repetir las comprobaciones de informe y regularización.

## 2. El informe y el cierre pueden asignar colores distintos

**Prioridad alta · RF-045 a RF-048 y RF-058 · reproducido con las fórmulas C# de la revisión.**

[InformePoa.Evaluate](../backend/InformePoa.cs) redondea a dos decimales antes de elegir el color. [CloseAsync](../backend/PoaEjecucionEndpoints.cs) usa el porcentaje sin redondear y exige una acción por cada actividad roja. La [vista de avances](../frontend/src/app/poa/poa-ejecucion.ts) también clasifica tras redondear. Con meta 100 y la misma cantidad declarada y verificada se obtuvo lo siguiente.

| Verificado | Informe | Cierre | ¿El cierre exige acción? |
|---:|---|---|---|
| 69,996 | Amarillo | Rojo | Sí |
| 70 | Amarillo | Amarillo | No |
| 89,996 | Verde | Amarillo | No |
| 90 | Verde | Verde | No |
| 110 | Verde | Verde | No |

**Arreglo propuesto.** Usar una única regla de clasificación para el informe y el cierre. Comparar con 70 y 90 antes de redondear para presentación y preservar el resultado por encima del 100 %. Aclarar en pantalla si se muestra cumplimiento declarado o verificado. Añadir los valores de la tabla a [semaforo_srs.py](../tests/semaforo_srs.py) e [informe_poa_srs.py](../tests/informe_poa_srs.py) y contrastarlos con la pantalla.

**Otro resultado reproducido.** Con una sola actividad acumulativa sin programación ni declaración, el detalle devuelve los tres valores nulos y el grupo muestra tres ceros. [Groups](../backend/InformePoa.cs) suma con sustitución por cero y [la pantalla](../frontend/src/app/poa/poa-informe.html) imprime esos totales. Preservar la ausencia cuando ningún dato del grupo existe y probar aparte el cero explícito, una combinación de datos presentes y ausentes y una meta positiva sin declaración.

## 3. Administración y planificación

| Prioridad y RF | Evidencia encontrada | Arreglo y comprobación |
|---|---|---|
| Alta · RF-006/007 | [La consulta de miembros](../backend/AdministracionAccesoEndpoints.cs) incluye al Administrador solicitante. [Accesos](../frontend/src/app/cuenta/accesos.ts) ofrece todos los miembros. La [restricción SQL](../backend/Migrations/0062_gestion_acceso.sql) impide la autosolicitud. El [manejo general](../backend/Program.cs) puede convertir ese rechazo en 503. | Excluir la propia cuenta del selector y validar la identidad en la API. Probar rechazo explícito sin persistencia y baja válida de un tercero con conservación de autoría. Predicción por inspección. |
| Alta · RF-006/051 | Las solicitudes de acceso se ordenan por fecha descendente y se limitan a 200. La [bandeja](../backend/Bandeja.cs) no consulta solicitudes de acceso. | Una pendiente antigua puede desaparecer de la lista de decisión. Priorizar pendientes y paginar el historial. Probar una pendiente seguida por 200 resoluciones. |
| Alta · RF-004 a RF-008 | Hay [aprobación de bajas y reactivaciones](auditoria/RF-006.md) y consulta organizacional. Faltan alta y suscripción, directorio laboral, asignación de roles y ámbitos y gestión de catálogos. | Empezar por [RF-004](auditoria/RF-004.md) y [RF-005](auditoria/RF-005.md). Reutilizar la aprobación existente. Para [RF-008](auditoria/RF-008.md) verificar que lo desactivado permanezca en el historial y desaparezca de nuevas selecciones. |
| Alta · RF-019/020 y RF-061/062 | [Propuesta](../backend/PoaParticipacionPropuesta.cs), [cambio](../backend/PoaCambioParticipantes.cs), [revisión Excel](../backend/PoaExcelEndpoints.cs) y [confirmación](../backend/PoaExcelConfirmar.cs) bloquean expresamente el POA multiárea. | Adaptar los trámites al área del producto. Verificar conformidad entre unidades, ambigüedades en el directorio y reversión íntegra si falla la última fila. Mantener la fuente laboral de solo lectura. |
| Alta · RF-029 | [Programación](../frontend/src/app/poa/poa-programacion.html) pasa `detail.responsables` a las modificaciones de todos los productos. [La API](../backend/PoaModificaciones.cs) valida contra la dependencia del producto. | En la vista institucional usar [membersOf](../frontend/src/app/poa/poa-programacion.ts) con el área del producto. Probar la reasignación de una actividad de la segunda área desde Planificación. |
| Media · RF-023/041/052 | [El flujo del producto](../backend/PoaProductoFlujo.cs) actualiza estado y motivo. Hay bitácora, pero [el historial funcional](../backend/PoaHistorialProducto.cs) reúne decisiones de modificación, reprogramación y descarte. | Incorporar observaciones, rechazos y aprobaciones iniciales a la cronología del producto con actor, fecha, motivo y versión. Verificar dos devoluciones sucesivas. |

## 4. Pruebas y mantenimiento

- **Nueve roles.** [F0](../tests/f0_smoke.py) incluye al Comité Estratégico. El [Involucrado](../tests/involucrado_srs.py) tiene ejecución separada bajo `SISPLAN_CI_INTERNA`. Incorporar a la verificación habitual un caso de asignación propia, otra ajena y revocación. Mantener la prueba con matrices originales en la aceptación aislada.
- **Contrato.** [OpenAPI](../contracts/pei.openapi.yaml) valida, pero faltan operaciones ya implementadas, entre ellas las cuatro de administración de accesos, el historial por producto, la propuesta y aprobación de calendario y la ejecución POA. Añadir una comprobación automática de correspondencia entre rutas de la API y el contrato.
- **Portabilidad.** En Windows, [verificar_f0.py](../contracts/verificar_f0.py) falló al leer el YAML como CP1252. Declarar UTF-8 en las lecturas y sustituir progresivamente el uso obsoleto de `RefResolver`.
- **Alcance.** Priorizar la consulta histórica por versión y estado de RF-058. La exportación de informes a Excel está excluida por el SRS v1.0. La importación de RF-061/062 sí forma parte del alcance.

## Evidencia de esta revisión

| Comprobación | Resultado |
|---|---|
| `dotnet build backend --nologo` | API compilada con 0 errores y 0 advertencias. |
| `npm ci`, `npm test -- --watch=false` y `npm run build` desde `frontend` | 116 pruebas aprobadas en 32 archivos. Compilación de producción correcta. |
| `python -X utf8 contracts/verificar_f0.py` con las dependencias de CI | 63 rutas, 81 operaciones y 7 ejemplos de F0 válidos. |
| Comparación de cálculos | Programa temporal de consola .NET con `Evaluate`, `Groups` y las expresiones de clasificación de `CloseAsync` extraídas del código. Se probaron los cinco porcentajes y el grupo sin datos. |
| Integración completa | El motor Docker local no estaba disponible. No se reejecutaron PostgreSQL, Keycloak ni Chromium. [Actions 50219832470](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/50219832470) es evidencia anterior del mismo árbol de archivos. |
