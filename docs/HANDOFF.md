# SISPLAN · entrega al equipo

## Entrega del 29 de diciembre de 2026

La [matriz vigente](GAPS.md) registra los 62 criterios principales del flujo del equipo.
RF-024 y RF-026 mantienen la distribución de aprobaciones del PR #51. Revisar esa diferencia
con el evaluador antes de afirmar conformidad literal con el SRS. Los cortes anteriores son históricos.

El [ensayo de RF-029](auditoria/RF-029-RETIRADAS.md) incluye las dos retiradas, la comprobación
de Edge y los pasos para la aceptación en grupo. Al actualizar la instalación, aplicar las
migraciones 0091 y 0092 con el migrador habitual antes de usar la nueva interfaz.
Para la demo local, seguir el [README](../README.md) y el [recorrido](RECORRIDO-UI.md).

## Continuación · POA en móvil y escritorio sin matrices privadas

El [recorrido de cierres, continuidad y adjuntos](auditoria/POA-MOVIL-CIERRES.md)
se incorpora a las pruebas habituales con datos de ensayo. Incluye consultas a
390 y 1280 px, descarga íntegra y presentación de un adjunto desde móvil. Los
nombres accesibles de descarga distinguen versión y referencia. Los libros
originales siguen siendo opcionales para este escenario; no se confunde su
contenido sintético con una importación Excel. El resultado está en los controles
del PR.

## Continuación · cambio estratégico en el recorrido habitual

La [revisión RF-015/016](auditoria/RF-015.md) incorpora a la CI habitual el
escenario completo de solicitud, ventana, rechazo, nueva propuesta y publicación.
Se compara el mapa histórico antes y después y se conservan los vínculos del POA.
El escenario usaba una condición exclusiva de la aceptación aislada; su resultado
nuevo se registra en los controles del PR.

## Continuación · ficha vigente del indicador

La [revisión de RF-012](auditoria/RF-012.md) contrasta los campos de la ficha,
las cuatro frecuencias y la revisión usada para medir. La regresión incluye una
ficha corregida antes de publicar: base 40 y meta 20 en revisión 2, con variación
25 para el valor 50. La API y Chromium deben conservar esa revisión. El resultado
de la ampliación se registra en los controles del PR.

## Continuación · consulta de evidencias por Auditor

La [revisión de RF-003](auditoria/RF-003.md) sustituye la advertencia histórica
sobre la ausencia de evidencia POA en Actions: el recorrido normal ya comprueba
su lectura sin escritura y la descarga de archivos. La regresión amplía las
denegaciones a avance, corrección y regularización, y compara el historial y el
archivo después de los intentos. Su resultado se registra en los controles del PR.

## Continuación · recuperación de continuidad

La solicitud inicial de continuidad entre años conserva su propuesta por usuario,
institución y ámbito. La recuperación no envía datos, respeta la versión de origen
y mantiene el texto tras rechazos o envíos sin confirmar. El alcance y las pruebas
están en [RF-059 · Continuidad](auditoria/RF-059-CONTINUIDAD.md).
Las conclusiones institucionales del corte de auditoría del 15 de diciembre deben
contrastarse con las implementaciones posteriores de administración y POA multiárea.

## Entrega funcional · 21-dic-2026

La [matriz vigente](GAPS.md) registra evidencia para el criterio principal de los 62 requisitos de SRS v1.0. Los últimos cambios cubren informes históricos, avisos, auditoría, recuperación de borradores y validación coordinada de las matrices. La [guía de verificación](EQUIPO-SRS-V1.md#verificación) explica cómo repetir la aceptación en una base desechable.

Las pruebas locales del último bloque incluyeron 142 pruebas Angular, compilación de producción de Angular y compilación Debug de la API .NET 10, revisión de filas, OpenAPI y recorridos HTTP con ambos Excel originales y directorio simulado. En esta comprobación local se ejecutaron los casos de matrices por separado. La ejecución completa de Docker del PR #35 corresponde al corte anterior.

Los apartados siguientes son históricos. Para conocer los límites y el estado actual, consulten la matriz vigente.

## Reparto de trabajo · 20-dic-2026

La [matriz funcional](GAPS.md) registra 44 requisitos hechos y 18 parciales tras [Actions 50366492867](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/50366492867). La [matriz de aceptación](AUDITORIA-ACEPTACION-2026-12-15.md) precisa la evidencia por requisito. Las entradas siguientes corresponden a entregas anteriores.

Ya se comprobaron administración, directorio, roles, participación y Excel multiárea, dos composiciones aprobadas, ejecución por ámbito y cierres. Para repartir el trabajo conviene empezar por los plazos y reglas que requieren definición y por la aceptación con datos originales. La [revisión técnica](REVISION-TECNICA-SRS-2026-12-18.md) enlaza las pruebas y el [inventario de ramas](REVISION-RAMAS-2026-12-18.md) recoge la poda.

## Rediseño de la interfaz · rama `feat/rediseno-ui` (16-dic-2026)

Ampliación de presentación, no del SRS: no cambia reglas de negocio ni permisos y no se tocaron las pruebas de
`tests/`. No hay presupuesto ni montos en ninguna pantalla nueva; la columna «Por definir» de la lista de POA
sigue igual porque las pruebas la verifican.

- **Tema**: oscuro con vidrio y acentos morado y rosa. Letra base de 17 px, mínimo 15 px y contraste alto.
  Los tokens y los componentes compartidos (`.kpi`, `.chip`, `.seccion`, `.filtros`, `.barra-progreso`, `.vacio`)
  están en `frontend/src/styles.css`.
- **Barra lateral por rol**: Tablero, Avisos (con contador), Planes estratégicos, Planes operativos, Seguimiento,
  Informes, Calendario, Auditoría, Mi perfil, Configuración y Cerrar sesión. Cada opción usa los mismos permisos de
  `auth/session.ts`. Pantallas nuevas en `frontend/src/app/cuenta/`: Avisos (bandeja completa con filtros),
  Seguimiento (resumen PEI y POA), Mi perfil y Configuración. Las preferencias de letra, contraste, transparencia y
  movimiento se guardan en el navegador.
- **Tablero**: KPI grandes y gráfico de altura fija. La bandeja se desplaza dentro de su tarjeta y enlaza a Avisos;
  ya no se expande con «ver N avisos más».
- **Planes estratégicos**: tarjetas seleccionables y detalle por secciones: estructura eje → objetivos →
  indicadores con meta, POA con estado, versión oficial, productos, actividades y avance, y revisión y mapa.
- **Seguimiento PEI y ejecución POA**: KPI, filtros (trimestre, búsqueda, actividad, mes, evidencia, semáforo),
  tarjetas con semáforo (umbrales del cierre oficial: 90 % y 70 %) y fechas con meses en español.
- **Calendario**: nuevo `GET /api/v1/calendario/eventos?desde&hasta` (solo lectura, documentado en OpenAPI) con
  vista de mes, agenda y filtros por tipo.
- **Demo**: segundo bloque idempotente en `infra/demo/datos.sql`; ver `infra/demo/README.md`.
- **Fechas**: los meses salen en español con `locale-es.ts` en las fechas largas. No se fijó `LOCALE_ID` global
  para no cambiar el formato de los números que verifican las pruebas.

### Pendiente

- La gestión de accesos cambió tras este rediseño. Consultar el corte del 18-dic-2026.
- Los cierres trimestrales oficiales no se simulan en la demo; se hacen desde Ejecución con Dirección de Planificación.
- Pantallas que solo recibieron el tema base sin reestructurar: programación del POA, continuidad,
  reprogramaciones, evaluación final del PEI e informe del POA.

## POA multiárea · formulación en un borrador compartido

Desde Programación, Planificación puede añadir áreas activas al expediente anual
existente. Cada Responsable de Área accede al mismo POA desde su listado y formula
solo los productos y actividades de su área. Planificación puede seleccionar un
área inscrita al crear una ficha y consultar la programación reunida. Un área
que no está inscrita no adquiere acceso. La revisión por `ETag` sigue siendo
común al expediente y evita sobrescribir cambios simultáneos.

`tests/formulacion_multi_area_srs.py` comprueba con dos responsables que ambas
áreas escriben en el mismo expediente y que consultar o editar fichas ajenas se
deniega sin cambios. El recorrido normal F2 también comprueba que sigue habiendo
un único POA por institución y año.

La aprobación por área y la publicación institucional se probaron dejando
una segunda área en borrador. El flujo de Excel y la gestión de
involucrados permanecen disponibles en POA de un área. El borrador multiárea
admite captura manual mientras se adapta el ámbito de esos trámites.

## POA multiárea · área del producto

La migración `0058` conserva en los productos existentes la dependencia del POA.
Las fichas nuevas y las importadas también guardan su área. El contrato devuelve
`dependenciaId` por producto y la API usa ese dato para validar responsables,
remitir fichas y seleccionar versiones técnicas para la composición. Una ficha
sin área recibe la dependencia al asignarla al POA, antes de programar actividades.
Las versiones ya aprobadas conservan su contenido.

Este bloque prepara el expediente multiárea sin ampliar todavía su visibilidad.
Quedan pendientes la inscripción de áreas en el expediente, el aislamiento de
sus subrecursos, la interfaz para formular por área y las aprobaciones separadas.
La prueba F2 comprueba el área de la ficha, la asignación inicial, el responsable
de otra área y la conservación del ámbito. La importación integrada verifica que
todos los productos queden asignados al área de formulación.

## Experiencia, demo y preparación de aceptación

El tablero ofrece accesos por responsabilidad a planes, informes y auditoría.
El [guion de demostración](DEMO-ACEPTACION.md) describe el ensayo con cuentas distintas,
los casos negativos y el esquema de presentación. La [matriz individual de aceptación](AUDITORIA-ACEPTACION-2026-12-15.md)
contiene los 62 RF con sus fuentes y pendientes; sus estados no equivalen a una auditoría final ejecutada.
El escenario de varias áreas permanece bloqueado por el modelo actual del POA.

## Punto de entrega · 15-dic-2026

La base compartida es `main`. Los PR #18–#23 están fusionados; el último bloque
funcional está en `c506822` (Excel POA integrado). No hace falta reanudar este chat
ni recuperar trabajo local para continuar desde esa base. El proyecto conserva
pendientes funcionales: esta entrega cierra los bloques incorporados, no certifica
los 62 requisitos del SRS.

Para actualizar un checkout limpio y comenzar un cambio independiente:

```sh
git switch main
git pull --ff-only origin main
git switch -c feat/nombre-del-requisito
```

Contrato vigente: **SRS v1.0**, con el orden de fuentes de
[GAPS.md](GAPS.md). El presupuesto permanece «Por definir»; no se admiten montos
ni exportación de planes o informes. La documentación histórica de v2 no modifica
ese alcance. La [guía del equipo](EQUIPO-SRS-V1.md) reúne los recorridos de aceptación;
el [README de la API](../backend/README.md#arranque-local-de-f0) y el
[README de Angular](../frontend/README.md#ejecución-local) explican el arranque.
Las credenciales se configuran en cada entorno, fuera del repositorio.

Verificación del último bloque funcional: [Actions 49485393724](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/49485393724)
completó satisfactoriamente API y Angular sobre `7eb7524424f08799b87e7ce39dbff43a0345f138`,
antes de fusionar el [PR #23](https://github.com/meliodr/Reto-desarollo-web-/pull/23).
Incluye 99 pruebas Angular, compilación de producción, OpenAPI, migraciones,
PostgreSQL, Keycloak y Chromium. El recorrido HTTP confirmó la carga integrada,
la reversión completa de una fila inválida y la constancia de Planificación.
La aceptación adicional con las matrices originales sigue siendo una ejecución
separada: no se presenta como cubierta por las capturas visuales simuladas.

### Pendientes que puede tomar el equipo

- **Expediente POA con varias áreas (RF-002/009/018/026):** actualmente la
  dependencia y el estado pertenecen al POA global. Separar el área del producto
  y la aprobación de cada composición, manteniendo RLS y versiones históricas.
- **Administración institucional (RF-004/006/008):** completar suscripción,
  habilitación y aprobación de accesos desde la aplicación, sin SQL manual.
- **Recuperación (RF-059):** las fichas de producto, descartes y evaluación final
  ya conservan propuestas locales. Faltan modificaciones, reprogramaciones,
  continuidad, participación y otros formularios de ejecución.
- **Consultas y aceptación:** integrar filtros históricos por versión y estado,
  y completar los casos pendientes detallados en [GAPS.md](GAPS.md).

El ensayo incompleto de recuperación de modificaciones se retiró del árbol de
trabajo y no se publicó. Existe un respaldo local fuera del repositorio; no es
una dependencia de esta entrega ni un bloque aprobado. Los apartados siguientes
son la bitácora histórica del trabajo incorporado.

## Continuación del 15-dic-2026 · carga Excel integrada

La revisión de la matriz POA devuelve también los ejes y objetivos de la versión
del PEI vinculada. Cada fila requiere una selección humana de eje; el objetivo
es opcional y debe pertenecer a él. Las referencias ajenas, inactivas o de otra
versión se rechazan. No se asignan coincidencias por nombre o numeración. Si la
denominación original difiere, Planificación deja constancia de la corrección
antes de confirmar; se conservan el texto original, los hallazgos y la resolución.

La confirmación incorpora productos, actividades y referencias en una sola
transacción. Un error en la última fila revierte todo, incluida la confirmación
de la matriz y la revisión del POA. La carga no aprueba productos ni completa por
inferencia las fichas requeridas para su remisión. El modo autónomo continúa
admitido y no acepta referencias estratégicas mientras no se vincule al PEI.

Validación local: 99 pruebas Angular, backend sin advertencias, compilación de
producción y OpenAPI de 61 rutas y 79 operaciones. La prueba HTTP nueva
`tests/poa_excel_integrada_srs.py` construye un libro ficticio, sin adjuntos del
usuario, y se ejecuta en F1 normal de Actions con ambos módulos habilitados.
Comprueba selección expresa, referencias inválidas, reversión de la última fila,
corrección por Planificación, conservación de cero y ausencia, y doble confirmación.
La prueba HTTP pasó en Actions `49485393724` antes del merge del PR #23. Chromium a 390 y
1280 px, con respuestas simuladas, comprobó selección manual, ausencia de
desbordamiento y conservación de las correcciones tras un rechazo 422.

## Continuación del 15-dic-2026 · evaluación final del PEI

RF-017 dispone de una evaluación final por expediente, sobre la última versión
publicada y únicamente después del fin de vigencia. Planificación registra los
resultados finales, el balance de riesgos, las lecciones aprendidas y una conclusión
por cada objetivo. No se exige una evaluación intermedia ni se inventa un promedio
entre indicadores de unidades distintas. La consulta incluye las últimas mediciones
validadas y los riesgos; al registrar se conserva una copia de ese contexto junto
con la versión, la fecha y el actor. El registro no reemplaza la planificación ni
admite sobrescritura. El Auditor conserva acceso de consulta.

La pantalla recupera la propuesta en la pestaña sin enviarla automáticamente y
conserva el texto ante errores. Los cambios de identidad, institución y ámbito
cancelan las peticiones y separan las copias locales. Una propuesta recuperada no
habilita el registro si la API indica que la vigencia o la versión no lo permiten.

Verificación local: backend sin advertencias, 97 pruebas Angular, compilación de
producción, contrato OpenAPI de 59 rutas y 76 operaciones. Chromium a 390 y 1280 px
comprueba recuperación sin envío, registro explícito y consulta posterior mediante
respuestas simuladas. La prueba HTTP `tests/evaluacion_pei_srs.py`, incorporada al
flujo normal F1, pasó en Actions migraciones, permisos, separación institucional,
validaciones, unicidad, auditoría y conservación de las mediciones 75/100. El
PR #22 se fusionó en `a01178d` tras los checks de API y Angular satisfactorios
del commit `303a2412` (ejecución `49483388259`).

## Continuación del 15-dic-2026 · interfaz de programación

El cronograma mensual del formulario POA ocupa una fila completa: cuatro
trimestres comparables en escritorio, dos en tamaños intermedios y uno en móvil.
Los campos y botones de las fichas usan tamaños legibles, los meses mantienen
áreas de interacción de 44 px y la ayuda distingue vacío de cero explícito.
La descripción del producto y las tareas tienen una fila completa; no se cambian
los datos enviados ni las reglas de autorización y programación.

Verificación: compilación Angular, 93 pruebas y Chromium a 390 y 1280 px con los
doce meses, cero, coma decimal y un mes vacío, sin desbordamiento. El recorrido
visual usa respuestas simuladas; la integración real sigue en Actions.

## Continuación del 15-dic-2026 · borradores de ficha y descarte

RF-059: las fichas de producto y solicitudes de descarte conservan su texto en
`sessionStorage`, separado por emisor, usuario, institución, rol, área y recurso.
Recuperar nunca presenta una solicitud ni confirma un guardado. Se conserva la
versión de base y se pide revisar la versión vigente si cambió. Un envío sin
respuesta queda identificado como incierto; una ventana cerrada no borra el texto.
Las copias se eliminan al confirmar el guardado o descartar expresamente la ficha.

Los archivos de descarte se deben seleccionar de nuevo al recuperar el texto:
no se almacenan sus bytes en la pestaña ni se pierde silenciosamente el adjunto.
La ficha pendiente puede consultarse aunque el POA haya dejado de ser editable.
La infraestructura compartida está en `auth/borradores-locales.ts`.

Validación local: 93 pruebas Angular y compilación de producción. Seis pruebas
nuevas cubren recuperación, ámbitos, almacenamiento fallido, versión cambiada,
adjunto y rechazo por ventana cerrada. Chromium comprobó ambas recuperaciones a
390 y 1280 px, sin POST/PUT durante la recuperación; usa respuestas simuladas.
La suite de integración ordinaria se ejecuta en Actions antes del merge.

RF-059 sigue parcial: faltan modificaciones ordinarias, reprogramaciones,
continuidad, participación, formularios de ejecución y otras propuestas. En la
revisión visual se observó que el formulario de programación mensual distribuye
su bloque completo como una sola columna alta en escritorio; requiere una mejora
de composición en el bloque de interfaz, sin cambiar sus reglas.

## Continuación del 15-dic-2026 · informes del POA

`/poas/informe` ofrece una pantalla con año, trimestre, área, producto, responsable,
eje y semáforo. Los filtros se aplican en la API antes de calcular los totales.
Se conservan todas las actividades oficiales del período: sin programación y
meta explícita cero aparecen como «No aplica» con indicadores diferentes.
El valor final usa el último mes programado del período. Una meta positiva sin
declaración conserva esa ausencia y muestra cero verificado. Los cierres
originales y las regularizaciones siguen consultándose por separado en el expediente.

La prueba HTTP `tests/informe_poa_srs.py` se ejecuta en el flujo normal F2 de
GitHub Actions y no requiere SQL adicional. `historial_informe_srs.py` amplía el
caso de cinco actividades con cero explícito y ausencia en T2 en la aceptación
aislada. Tres pruebas Angular cubren filtros, error, cancelación y cambio de
institución. La revisión visual en Chromium a 390, 1280 y 1440 px usa datos
simulados: verifica legibilidad y ausencia de desbordamiento, no cálculos ni acceso.

Pendiente de este frente: unificar la consulta histórica con filtros adicionales
por versión y estado, ampliar recuperación de borradores y confirmar la carga
integrada. No se considera terminado el proyecto por incorporar esta pantalla.

## Continuación del 15-dic-2026 · validación de remisión

Tras los PR #13–#17, `PoaValidacionRemision.cs` comprueba la descripción y el
responsable principal activo del área, las actividades y sus medios de verificación
antes de remitir. No completa datos automáticamente en productos antiguos ni
importados. Los campos pendientes se devuelven juntos (422); el borrador y su
ETag se conservan. La programación existente proporciona la meta operativa;
indicador descriptivo y tareas siguen siendo opcionales según la tabla del SRS.

Regresiones: `f2_f3_avance.py` (borrador parcial → denegación sin cambios → ficha
completa → revisión), `poa_excel_confirmacion.py` (la importación incompleta
también se deniega) y `poa-programacion.spec.ts` (se muestran todos los campos
pendientes y no se anuncia una remisión efectiva). Los escenarios históricos
completan expresamente sus fichas por API en `tests/formulacion_srs.py`.

Este bloque no cierra por sí solo RF-022 ni el soporte de varias áreas en el
expediente anual. Los apartados históricos siguientes conservan su fecha de base.

Estado al 14-dic-2026 de la rama que completa los requisitos del SRS v1.0 marcados como faltantes o parciales en
[GAPS.md](GAPS.md). Base: `main` 43c3d70. Documento que manda: `SRS-v1.0.pdf` (62 RF, sin RNF medibles).

## Bloques hechos y probados

Cada bloque pasó la suite completa (`infra/ci/aceptacion-srs.sh`, salida 0) y los tests de Angular antes del commit.

| Bloque | RF | Commit | Prueba principal |
|---|---|---|---|
| 0 | Inventario | `47e503a` docs(gaps), `de403c2` LF en scripts | — |
| 1 | RF-019 Proponer involucrados | `ce144a3` | `tests/participacion_srs.py` |
| 2 | RF-020 Cambio de participantes | `53c6043` | `tests/cambio_participantes_srs.py` |
| 3 | RF-050/010 Ámbito por expediente | `13fb506` | `tests/alcance_srs.py` |
| 4 | RF-029/030/031/032 Modificación ordinaria, versiones A1/B2 | `f1eeef5` | `tests/modificacion_srs.py` |
| 5 | RF-033 Descarte de producto | `3a79f83` | `tests/descarte_srs.py` |
| 6 | RF-034/035/036 Alineación PEI–POA | `b3185d6` | `tests/alineacion_srs.py` |
| 7 | RF-015 Cambio estratégico | `8197f6e` | `tests/cambio_estrategico_srs.py` |
| 8 | RF-041/047 Historial e informe (ver abajo) | `3b8eb45` | `tests/historial_informe_srs.py` |

## Bloque 8: RF-041 historial del producto y RF-047 informe del POA

Commit `3b8eb45`. Pasó la corrida enfocada (`SISPLAN_CASO=correcciones`, salida 0) y Angular (80/80, build OK). **No se corrió la suite completa** después de este commit.

Hecho:
- `GET /poas/{id}/productos/{producto}/historial` (`backend/PoaHistorialProducto.cs`).
  - Ejecución por mes con la programación aplicable: con resultado, la versión del producto vigente al declararlo; sin resultado, la última versión que entró en un POA oficial (un descarte la conserva).
  - Por mes da lo programado, declarado y verificado, la situación, la verificación, las explicaciones, las evidencias y los cierres trimestrales.
  - La planificación va aparte: versiones, diferencias entre versiones consecutivas por actividad y decisiones de modificación, reprogramación y descarte, con fechas y autores.
- `GET /poas/informe?anio=&trimestre=` (`backend/InformePoa.cs`), con la versión oficial vigente.
  - Agrupa por área e institución y por (unidad, regla).
  - Las acumulativas suman; el valor final usa el último corte y no se suma.
  - Da la distribución por semáforo (umbrales 90/70, como los cierres) sin promedio global. El alcance lo fija la RLS.
- Angular: `frontend/src/app/poa/poa-historial.ts`, que se abre por producto desde la programación, con su spec.
- Prueba: `tests/historial_informe_srs.py`, encadenada en `participacion_srs.py` después del descarte.

Falta:
- Documentar las dos rutas y sus esquemas en `contracts/pei.openapi.yaml`.
- La pantalla Angular del informe, con filtros por año y trimestre. Va con RF-058 (bloque 10).
- Correr la suite completa sin `SISPLAN_CASO`.

No falla nada conocido.

## Bloques pendientes en la planificación anterior

### Bloque 9 · frente C: RF-018, RF-022 a RF-028

Todos existen en `main` y están **parciales**; el trabajo es verificar contra el SRS y cerrar huecos. Lo que falta, según GAPS.md:

- RF-018: campos de captura de la tabla p.6 (indicador operativo, tareas).
- RF-022: validar la programación según la regla del indicador (cobertura, tasa, valor final).
- RF-023: probar que un producto rechazado queda fuera de la consolidación.
- RF-024: exigir una nueva aprobación del área si cambia la selección o la versión antes de incorporarla.
- RF-025: distinguir «seleccionado» de «publicado» en la vista.
- RF-026: vista de decisión por área con productos y versiones.
- RF-027: probar que la aprobación de una sola área no activa el POA.
- RF-028: eliminar un borrador de POA según sus dependencias.

Recorrido sugerido con `POA TI 2026 V2 (1).xlsx`: en él aparece un «Producto 8» duplicado y hay actividades vacías.

### Bloque 10 · frente E: RF-058, RF-059, RF-003

- RF-058: informes por área e institución. El backend de RF-047 (`GET /poas/informe`) ya da los totales; falta la pantalla con filtros. Decisión 08 del equipo: informes internos, **sin exportación**. Por eso no se tocó `feat/avances-poa-revision`, que exporta a Excel.
- RF-059: recuperar borradores en los formularios POA y en las solicitudes cuya ventana venció. Hoy solo lo hacen la visión del PEI, `mis-actividades` y la programación.
- RF-003: extender la prueba del Auditor a los expedientes PEI.

## Decisiones de negocio ya tomadas (no volver a discutir)

- **RF-019:** el Responsable propone a los involucrados en el producto en borrador y el Director de Área los autoriza al `elevar`. La participación queda ligada a la versión aprobada del producto.
- **RF-020:** el cambio de participantes se pide sobre esa misma versión. Lo decide el Director de Área, con la conformidad de la otra unidad cuando la persona viene de otra. Solo surte efecto al aplicarse; quien se retira conserva su autoría.
- **RF-050:** los dos roles administrativos quedan bloqueados en todos los expedientes POA.
- **RF-029/030:** el Director de Área revisa y el Director de Planificación aprueba y aplica. Solo cambian actividades y solo los meses futuros. Una sola solicitud activa por producto; la base obsoleta se detecta y se actualiza.
- **RF-033:** el descarte va directo al Director de Planificación, sin revisión de Área ni de la Máxima Autoridad. La evidencia es una URL o un archivo de hasta 5 MiB.
- **RF-034/035/036:** cada producto se vincula a un eje y, de forma opcional, a un objetivo. El sistema sugiere coincidencias pero nunca las asigna. Planificación resuelve con constancia (equivalencia confirmada, corregido, incompatible, sin correspondencia o inaplicable), sin crear una versión nueva del POA. Un POA autónomo no se bloquea.
- **RF-015:** reutiliza el flujo de versiones del PEI. Toda revisión de un PEI oficial es una solicitud de cambio estratégico: lleva ventana, justificación, elementos y evidencia. Solo pasa a la Máxima Autoridad con la ventana de solicitudes abierta. La MA aprueba, devuelve o **rechaza en firme**; una versión rechazada queda como historia y no bloquea solicitudes nuevas. Planificación publica aun después de cerrar la ventana, y hasta entonces rige la versión oficial anterior.

## Cómo correr las pruebas en Windows

1. Abre **Docker Desktop** y espera a que el daemon esté listo. La suite levanta PostgreSQL, Keycloak y Chromium en contenedores.
2. El repo debe usar finales de línea LF, o los scripts de `infra/ci` fallan dentro de Linux:
   ```
   git config core.autocrlf false
   git config core.eol lf
   ```
   Si el clon se hizo con otro valor, vuelve a extraer los archivos: `git rm --cached -r . && git reset --hard`.
3. Frontend: `npm --prefix frontend ci`, luego `npm --prefix frontend test -- --watch=false` y `npm --prefix frontend run build`.
4. Backend: `dotnet build backend`.
5. Suite de aceptación, desde Git Bash en la raíz del repo, con las matrices de la carpeta del proyecto:
   ```
   SISPLAN_MATRIZ_POA="../POA TI 2026 V2 (1).xlsx" \
   SISPLAN_MATRIZ_PEI="../Ejes y Objetivos DIGEMAPS (1).xlsx" \
   bash infra/ci/aceptacion-srs.sh
   ```
   La corrida completa tarda varios minutos y termina con salida 0. Para una corrida enfocada, define `SISPLAN_CASO`:
   - `correcciones`: POA con el PEI deshabilitado; incluye la cadena de participación → modificación → descarte → historial/informe.
   - `alineacion`: los dos módulos; incluye `f1_publicacion` con RF-015 y la alineación.
6. El runner toma una instantánea del árbol al arrancar. Lo que cambies después no entra en esa corrida.
7. Las pruebas usan años propios para no chocar: el período de un PEI publicado no puede solaparse con otro. En uso: 2002, 2026, 2090, 2170, 2260, 2312–2320, 2340–2343. Para un caso nuevo, elige un año libre.
