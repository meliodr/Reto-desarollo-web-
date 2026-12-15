# Brechas del SRS v1.0 frente a `main`

**Contrato:** `SRS-v1.0.pdf` (fuente C, SHA-256 `c30f5991…4fc54e8a`). Las demás fuentes siguen el orden de `SISPLAN-Cruce.json`: C > B (SRS v2) > Excel D/E > A (`SRS_SISPLAN.pdf`). **Base revisada:** `main` en `43c3d70` (14-dic-2026), que incluye los PR #8–#11.

Este inventario parte de [AUDITORIA-SRS-V1.md](AUDITORIA-SRS-V1.md) y de [ACEPTACION-SRS-V1.md](ACEPTACION-SRS-V1.md). Los añadidos posteriores de #9–#11 son la bandeja, la comparación de auditoría, el acceso del Involucrado, las agrupaciones de cierres y la recuperación de actividades. Cada fila se contrastó con el código actual.

**Estados**
- **Hecho:** una prueba reproducible del repositorio cubre el criterio principal. Puede quedar algún caso límite documentado.
- **Parcial:** hay código y alguna prueba, pero falta un comportamiento exigido.
- **Falta:** no hay implementación del comportamiento.

Este documento no certifica la aceptación. Sirve para ordenar el trabajo.


**Actualización 15-dic-2026:** el PR #18 (`main` `9a6c4ca`) añadió la validación
completa de la ficha antes de remitir y pasó los recorridos de API, OIDC y Chromium
además de Angular. El bloque de informes añade la pantalla y los filtros del POA,
y corrige la desaparición de actividades sin programación trimestral. La matriz
original conserva su base histórica; estas actualizaciones no certifican los 62 RF.
La prueba HTTP del informe se ejecuta en el flujo normal F2 de CI; los casos con
matrices y SQL de la aceptación aislada no se sustituyen por capturas simuladas.

## Matriz RF

**Auditoría institucional, 15-dic-2026:** se revisaron conjuntamente RF-004 a RF-008
contra el SRS y las rutas/pantallas de main `4fdeb19`. RF-005 tiene PASS del
subconjunto de consulta de solo lectura en Actions `49607055861`, sin certificar
todo el directorio organizacional. RF-004/006/008 tienen FAIL de los flujos de
gestión requeridos por inspección: las tablas, roles y consultas existentes no
implementan esas operaciones ni sus aprobaciones. RF-007 sigue NOT VERIFIED para
la baja de usuario con conservación de todo su historial. Las fichas
[RF-004](auditoria/RF-004.md), [RF-005](auditoria/RF-005.md),
[RF-006](auditoria/RF-006.md), [RF-007](auditoria/RF-007.md) y
[RF-008](auditoria/RF-008.md) registran criterios, evidencia y límites.
Estos resultados no modifican el conteo histórico Hecho/Parcial de la tabla;
la aceptación individual se sigue en la matriz de auditoría.

| Requisito | Estado | Dónde está en el código | Qué falta exactamente |
|---|---|---|---|
| RF-001 Registro de PEI | Hecho | `backend/Pei.cs`, `PeiRepository.cs`, `tests/pei_smoke.py`, `tests/flujo_smoke.py` | `tests/registro_pei_srs.py` verifica por HTTP cuatro/cinco años, rechazos sin alta parcial, estrategia estructurada, borradores e independencia con POA deshabilitado. PASS en Actions `49556958603`; alcance y evidencia en [RF-001](auditoria/RF-001.md). |
| RF-002 Formulación de POA | Parcial | `backend/PoaEndpoints.cs`, `PoaProgramacionEndpoints.cs`, `tests/f2_f3_avance.py` | Captura autónoma por Responsable y Analista e aislamiento verificados por HTTP en Actions `49598120580`. Brecha multiárea confirmada (otra área sin acceso y alta del mismo año 409). Falta resolver el expediente común y verificar períodos abiertos; ver [RF-002](auditoria/RF-002.md). |
| RF-003 Auditor consulta evidencias | Hecho | `backend/AccesoInstitucional.cs`, `tests/producto_individual.py` | PEI verificado por HTTP real en Actions `49605579747`: lectura, denegaciones y snapshot intacto. POA cuenta con cobertura histórica condicionada a aceptación aislada; ver [RF-003](auditoria/RF-003.md). |
| RF-004 Alta institucional | Parcial | `backend/InstitucionEndpoints.cs`, `SesionInstitucional.cs`, `tests/f0_organizacion.py` | Suscripción y habilitación de módulos por el Superadministrador sin SQL. |
| RF-005 Consulta organizacional | Parcial | `GET /organizacion`, `tests/f0_organizacion.py` | Elegir involucrados entre unidades desde la consulta (depende de RF-019). |
| RF-006 Administración de acceso | Parcial | `backend/AccesoInstitucional.cs`, `tests/f0_interfaz.py` | Aprobación de la gestión por el Superadministrador y catálogo completo de ámbitos. |
| RF-007 Desactivación | Parcial | `backend/SesionInstitucional.cs`, `tests/f0_smoke.py` | Probar que se conservan la autoría y las asignaciones tras la baja. |
| RF-008 Configuración institucional | Parcial | `backend/CatalogoPeiEndpoints.cs`, `Migrations/0008_base_institucional.sql` | Valores desactivados fuera de nuevas selecciones pero visibles en el historial. |
| RF-009 Períodos y expediente único | Parcial | `Migrations/0029_expediente_poa_anual.sql`, `tests/f0_smoke.py` | Transiciones de vigencia del PEI sucesor y trabajo de varias áreas en un POA. |
| RF-010 Autorización de operaciones | Hecho | `backend/AccesoInstitucional.cs`, `AlcancePoa.cs`, `SesionInstitucional.cs`, RLS en migraciones, `tests/alcance_srs.py` | — (cada subrecurso de `/poas/{id}` comprueba el ámbito por separado y responde 404 fuera de él). |
| RF-011 Estructura del PEI | Parcial | `backend/Eje.cs`, `Objetivo.cs`, `Indicador.cs`, `RiesgoEstrategico.cs`, `tests/ejes_smoke.py` | Vínculos de línea e indicador con el resultado en una prueba. |
| RF-012 Indicadores estratégicos | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `tests/f2_f3_avance.py` | — |
| RF-013 Mapa estratégico | Parcial | `backend/MapaEstrategico.cs`, `tests/f1_mapa.py` | Riesgos, líneas y versión visible en un mismo recorrido. |
| RF-014 Revisión del PEI | Parcial | `backend/FlujoPei*.cs`, `tests/f1_publicacion.py` | Prueba de cada transición y de la autoría de las observaciones. |
| RF-015 Cambio estratégico justificado | Hecho | `Migrations/0053_cambio_estrategico.sql`, `backend/PeiCambios.cs`, `FlujoPeiRepository.cs`, `PeiRepository.cs`, `frontend/src/app/pei/pei-versiones.ts`, `tests/cambio_estrategico_srs.py` | — (decisiones del equipo: toda revisión del PEI oficial es un cambio estratégico con justificación, elementos, evidencia, diferencias y efectos en POA; solo pasa a la Máxima Autoridad con la ventana abierta; la Máxima Autoridad aprueba o rechaza en firme; Planificación publica aun tras la ventana y hasta entonces rige la versión anterior). |
| RF-016 Publicación del PEI | Parcial | `backend/FlujoPeiRepository.cs`, `tests/f1_publicacion.py` | Distinguir «aprobada pendiente» de «oficial» en todos los casos. |
| RF-017 Evaluación estratégica | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `PeiEvaluacionFinal.cs`, `Migrations/0057_evaluacion_final_pei.sql`, `frontend/src/app/pei/pei-evaluacion-final.ts`, `tests/evaluacion_pei_srs.py` | Cierre final con balances por objetivo, riesgos, lecciones y copia de las mediciones consultadas. Prueba HTTP real satisfactoria en Actions `49483388259`, PR #22. Las evaluaciones intermedias no son requisito previo del cierre. |
| RF-018 Formulación individual | Parcial | `backend/PoaValidacionRemision.cs`, `PoaProductoFlujo.cs`, `tests/f2_f3_avance.py`, `tests/poa_excel_confirmacion.py` | Ficha y medio de verificación exigidos antes de remitir, con borrador parcial recuperable. Falta completar el contexto de producto por área dentro del expediente anual común (RF-002/009). |
| RF-019 Participación inicial | Hecho | `backend/PoaParticipacionPropuesta.cs`, `Migrations/0048_propuesta_participacion.sql`, `0049_cambio_participantes.sql`, `frontend/src/app/poa/poa-participaciones.ts`, `tests/participacion_srs.py` | — (la propuesta declara la unidad de procedencia; si es otra unidad, su Director da la conformidad antes de elevar). |
| RF-020 Cambio de participantes | Hecho | `backend/PoaCambioParticipantes.cs`, `Migrations/0049_cambio_participantes.sql`, `frontend/src/app/poa/poa-cambios-participacion.ts`, `conformidades-participacion.ts`, `tests/cambio_participantes_srs.py` | — (decisión del equipo: se aplica sobre la versión aprobada vigente, sin nueva versión; una versión posterior obliga a presentar de nuevo). |
| RF-021 Presupuesto visible | Parcial | `frontend/src/app/poa/poa-list.ts`, `poa-list.spec.ts` | Prueba HTTP de rechazo de montos en el árbol actual. |
| RF-022 Programación y cronograma | Parcial | `backend/PoaProgramacionEndpoints.cs`, `Migrations/0017`, `0041` | Validar por regla de indicador (cobertura, tasa, valor final). |
| RF-023 Revisión del producto | Parcial | `backend/PoaProductoFlujo.cs` (remitir/elevar/aprobar_tecnico/observar/rechazar) | Exclusión del rechazado de la consolidación, probada. |
| RF-024 Aprobación del POA de área | Parcial | `backend/PoaComposicion.cs` (`enviar`, `aprobar_area`, `devolver`, `rechazar`) | Reaprobación obligatoria si cambia la selección o la versión antes de incorporarla. |
| RF-025 Versión aprobada del producto | Parcial | `PoaProductoFlujo.cs` crea la versión 1 en `aprobado_tecnico` | Mostrar «seleccionado» frente a «publicado». |
| RF-026 Consolidación institucional | Parcial | `PoaComposicion.cs` (`consolidar`) | Vista de decisión por área, con productos y versiones. |
| RF-027 Publicación del POA | Parcial | `PoaComposicion.cs` (`publicar` → `poa_version_oficial`) | Prueba de que la aprobación de un área por sí sola no activa el POA. |
| RF-028 Borradores | Parcial | `backend/PeiRepository.cs`, `PoaEndpoints.cs` | Eliminar un borrador POA según sus dependencias. |
| RF-029 Solicitud de modificación | Hecho | `backend/PoaModificaciones.cs`, `Migrations/0050_modificacion_producto.sql`, `frontend/src/app/poa/poa-modificaciones.ts`, `tests/modificacion_srs.py` | — (decisión del equipo: revisa el Director de Área y aprueba y aplica el Director de Planificación, sin la Máxima Autoridad; solo actividades desde la ventana, sin tocar lo ejecutado). El descarte de producto sigue en RF-033. |
| RF-030 Aplicación de un cambio oficial | Hecho | `PoaModificaciones.cs` (`ApplyModificationAsync`), `PoaAplicarReprogramacion.cs`, `tests/modificacion_srs.py` | — (versión anterior inmutable, numeración consecutiva, decisiones con fecha y actor en el expediente). |
| RF-031 Composición histórica del POA | Hecho | `PoaModificaciones.cs`, `PoaAplicarReprogramacion.cs`, `tests/modificacion_srs.py` | — (la prueba verifica A1/B1 → A2/B1 → A2/B2 en versiones oficiales consecutivas). |
| RF-032 Solicitudes simultáneas | Hecho | índice único `poa_modificacion_activa`, `PoaModificaciones.cs`, `tests/modificacion_srs.py` | — (una activa por producto, doble aplicación y base obsoleta → 409; el solicitante actualiza su propuesta; la ejecución convive con el trámite). |
| RF-033 Exclusión y descarte | Hecho | `backend/PoaDescartes.cs`, `Migrations/0051_descarte_producto.sql`, `frontend/src/app/poa/poa-descartes.ts`, `tests/descarte_srs.py` | — (decisión del equipo: va directo al Director de Planificación, sin Área ni Máxima Autoridad; la exclusión de actividades se hace por modificación ordinaria, RF-029). |
| RF-034 Alineación en la creación o carga | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py`, `backend/PoaExcelConfirmar.cs` | — (decisión del equipo: cada producto se relaciona con un eje y, si procede, un objetivo de la versión del PEI del POA; la carga Excel conserva el eje que declara la matriz). |
| RF-035 Comprobación de referencias | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py` | — Señala eje faltante o ajeno a la versión, objetivo de otro eje, ejes u objetivos inactivos, nombres distintos, vigencia y versión posterior; sugiere coincidencias sin asignarlas. Un POA autónomo no queda bloqueado. |
| RF-036 Resolución de compatibilidad | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py` | — Analista o Director de Planificación resuelven con constancia (equivalencia confirmada, corregido, incompatible, sin correspondencia, inaplicable), sin versión oficial nueva del POA. Probado con el caso real «Eje 4». |
| RF-037 Avances de actividad | Hecho | `backend/PoaEjecucionEndpoints.cs`, `tests/reprogramacion_srs.py` | — |
| RF-038 Registro de evidencia | Hecho | `PoaEjecucionEndpoints.cs`, `tests/evidencia_archivo_srs.py` | — |
| RF-039 Revisión de evidencia | Parcial | `backend/PoaCorrecciones.cs`, `tests/producto_individual.py` | Otros tipos de soporte y ámbitos de revisión. |
| RF-040 Contexto de ejecución | Hecho | `Migrations/0044_contexto_avance.sql`, `tests/semaforo_srs.py` | — |
| RF-041 Historial de ejecución | Hecho | `backend/PoaHistorialProducto.cs` (`GET /poas/{id}/productos/{producto}/historial`), `frontend/src/app/poa/poa-historial.ts`, `tests/historial_informe_srs.py` | Documentar la ruta en `contracts/pei.openapi.yaml`. |
| RF-042 Calendario trimestral | Parcial | `backend/CalendarioEndpoints.cs`, `tests/calendario_srs.py` | Aplicar las ventanas a cada trámite estratégico y operativo. |
| RF-043 Corrección delimitada | Parcial | `PoaCorrecciones.cs`, `tests/producto_individual.py` | Datos editables distintos de la referencia de evidencia. |
| RF-044 Solicitudes oportunas tras el cierre | Parcial | `PoaCorrecciones.cs`, `FlujoPeiRepository.cs` | Reprogramaciones tras el cierre. El cambio estratégico ya exige la ventana de solicitudes (RF-015). |
| RF-045 Cumplimiento individual | Hecho | `tests/semaforo_srs.py` | — |
| RF-046 Valores no evaluables | Parcial | `tests/semaforo_srs.py` | Reglas de reducción, máximos y medias. |
| RF-047 Agregación por tipo de meta | Hecho | `backend/InformePoa.cs`, `frontend/src/app/poa/poa-informe.ts`, `tests/informe_poa_srs.py`, `tests/historial_informe_srs.py`, contrato OpenAPI | Acumulativas por unidad, valor final por corte sin suma, ausencia y cero distinguidos. La aceptación aislada amplía los casos de resultados verificados. |
| RF-048 Semáforo y acción correctiva | Hecho | `tests/semaforo_srs.py`, `tests/producto_individual.py` | — |
| RF-049 Consolidación anual | Parcial | `Migrations/0024_cierre_anual.sql`, `tests/producto_individual.py` | Reprogramaciones y regularizaciones posteriores al año. |
| RF-050 Consulta según responsabilidad | Hecho | `backend/SesionInstitucional.cs`, `AlcancePoa.cs`, `Participacion.cs`, `frontend/src/app/auth/session.ts`, `tests/alcance_srs.py`, `tests/participacion_srs.py` | — (decisión del equipo: Superadministrador y Administrador Institucional no consultan expedientes PEI/POA; el Administrador conserva la bitácora). |
| RF-051 Bandeja de trabajo | Parcial | `backend/Bandeja.cs`, `frontend/src/app/institution-home.ts` | Incluye ya cambios de participantes y conformidades (RF-020). Faltan los pendientes de RF-029/033 cuando existan. |
| RF-052 Auditoría de operaciones | Parcial | `GET /auditoria`, `frontend/src/app/auth/auditoria.ts` | Vincular solicitud, decisión y versiones en cada evento funcional. |
| RF-053 Reprogramación | Hecho | `PoaReprogramaciones.cs`, `PoaAplicarReprogramacion.cs`, `tests/reprogramacion_srs.py`, `tests/modificacion_srs.py` | — (al aplicar, los involucrados pasan a la versión nueva del producto). |
| RF-054 Continuidad entre años | Hecho | `backend/PoaContinuidad.cs`, `tests/continuidad_srs.py` | — |
| RF-055 Resultado con revisión pendiente | Parcial | `frontend/src/app/poa/poa-ejecucion.ts` | Recorrido del ejemplo de diez actividades. |
| RF-056 Evidencias pendientes | Parcial | `backend/PoaPendientesCierre.cs` | Intervención específica del aportante. |
| RF-057 Regularización histórica | Hecho | `tests/producto_individual.py`, `poa-ejecucion.spec.ts` | — |
| RF-058 Consultas e informes | Parcial | `poa-informe.ts`, API `GET /poas/informe`, `tests/informe_poa_srs.py`, `poa-informe.spec.ts`, `poa-ejecucion.ts`, `pei-seguimiento.ts` | Pantalla de informe vigente con año, trimestre, área, producto, responsable, eje y cumplimiento. Falta integrar la consulta histórica por versión y estado y certificar todas las agrupaciones estratégicas. |
| RF-059 Recuperación tras desconexión | Parcial | `pei-form.ts`, `poa/mis-actividades.ts`, `poa-programacion.ts` | Solicitudes con ventana vencida y demás formularios POA. |
| RF-060 PEI sucesor | Hecho | `backend/PeiSucesion.cs`, `tests/f1_publicacion.py` | — |
| RF-061 Carga desde Excel | Parcial | `MatrizPoaExcel.cs`, `PeiExcelEndpoints.cs`, `PoaExcelAlineacion.cs`, `tests/pei_excel_import_smoke.py`, `tests/poa_excel_confirmacion.py`, `tests/poa_excel_integrada_srs.py` | Carga POA vinculada con selección explícita de eje y objetivo opcional, verificada por HTTP real en Actions `49485393724` (PR #23). Falta certificar el alta coordinada de ambos planes. |
| RF-062 Validación previa | Parcial | idem, `revision-excel-poa.ts`, `PoaAlineacion.cs` | La carga integrada exige referencias válidas y constancia de Planificación si el eje original difiere; la atomicidad y conservación del origen pasaron en Actions `49485393724`. Falta certificar todas las correspondencias institucionales de las matrices reales. |

**Resumen de la matriz actualizada:** 28 hechos, 34 parciales y ningún faltante. Los estados no sustituyen la aceptación integral.

## Requisitos no funcionales

El SRS v1.0 no define RNF medibles. Los dos RNF de la fuente A (`SRS_SISPLAN.pdf`) son históricos y no se reactivan. Se mantienen los controles explícitos de permisos, aislamiento por institución (RLS), MFA y auditoría. No se inventan umbrales.

## Exclusiones (SRS v1.0 §1)

Montos y ejecución presupuestaria, compras/PACC, M05, proyectos independientes, campos personalizados, importaciones distintas de RF-061 y exportación de informes. La rama `feat/avances-poa-revision` (exportación del informe POA a Excel) choca con esta exclusión y no está en `main`.

## Orden de trabajo

Plan por bloques en `feat/completar-gaps`: RF-019 → RF-020 → RF-050/010 → RF-029/030/031/032 (RF-031 se cerró con el mismo bloque) → RF-033 → RF-035/036 → RF-015 → RF-041/047 → frente C (RF-018, 022–028) → frente E (RF-058/059). Este documento se actualiza al cerrar cada bloque.
