# Auditoría de aceptación · preparación del 15-dic-2026

Base inspeccionada: `5e790ea`. Fuentes: `GAPS.md`, `HANDOFF.md`, pruebas y código de main. Este documento prepara la verificación individual; no constituye una auditoría final ejecutada.

Los estados Hecho/Parcial se transcriben de GAPS y son declaraciones de cobertura, no resultados nuevos. Las suites de CI aprobadas cubren recorridos concretos; no permiten asignar PASS automáticamente a todos los requisitos.

## Registro individual

Para cerrar cada fila: rol e institución, datos iniciales, pasos, esperado, observado, comando, commit y enlace de ejecución. Usar PASS solo con evidencia del criterio completo, FAIL si se reproduce un incumplimiento y NOT VERIFIED si no se ejecutó o la evidencia es insuficiente.

| RF y criterio | Estado declarado | Evidencia a revisar | Pendiente declarado | QA individual en esta revisión |
|---|---|---|---|---|
| RF-001 Registro de PEI | Hecho | `backend/Pei.cs`, `PeiRepository.cs`, `tests/registro_pei_srs.py`, `tests/f1_publicacion.py` | Registro independiente verificado; ver alcance en [RF-001](auditoria/RF-001.md). | PASS · HTTP real [Actions 49556958603](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/49556958603) |
| RF-002 Formulación de POA | Parcial | `tests/formulacion_autonoma_srs.py`, [ficha RF-002](auditoria/RF-002.md) | Resolver trabajo multiárea en el expediente anual y verificar períodos abiertos. | PASS captura autónoma; FAIL multiárea · Actions 49598120580 |
| RF-003 Auditor consulta evidencias | Hecho | `tests/auditor_evidencia_pei_srs.py`, `tests/producto_individual.py`, [ficha RF-003](auditoria/RF-003.md) | Reejecutar aceptación POA aislada; PEI verificado por HTTP real. | PASS PEI · Actions 49605579747; POA aislado NOT VERIFIED en este bloque |
| RF-004 Alta institucional | Parcial | [Ficha RF-004](auditoria/RF-004.md) | Suscripción y habilitación de módulos por el Superadministrador sin SQL. | FAIL flujo administrativo · inspección de rutas y UI |
| RF-005 Consulta organizacional | Parcial | [Ficha RF-005](auditoria/RF-005.md) | Elegir involucrados entre unidades desde la consulta (depende de RF-019). | PASS consulta de solo lectura · Actions 49607055861; directorio completo NOT VERIFIED |
| RF-006 Administración de acceso | Parcial | [Ficha RF-006](auditoria/RF-006.md) | Aprobación de la gestión por el Superadministrador y catálogo completo de ámbitos. | FAIL gestión/aprobación de accesos · inspección |
| RF-007 Desactivación | Parcial | [Ficha RF-007](auditoria/RF-007.md) | Probar que se conservan la autoría y las asignaciones tras la baja. | NOT VERIFIED baja con conservación de historial |
| RF-008 Configuración institucional | Parcial | [Ficha RF-008](auditoria/RF-008.md) | Valores desactivados fuera de nuevas selecciones pero visibles en el historial. | FAIL gestión/aprobación de catálogos · inspección |
| RF-009 Períodos y expediente único | Parcial | `Migrations/0029_expediente_poa_anual.sql`, `tests/f0_smoke.py` | Transiciones de vigencia del PEI sucesor y trabajo de varias áreas en un POA. | NOT VERIFIED |
| RF-010 Autorización de operaciones | Hecho | `backend/AccesoInstitucional.cs`, `AlcancePoa.cs`, `SesionInstitucional.cs`, RLS en migraciones, `tests/alcance_srs.py` | — (cada subrecurso de `/poas/{id}` comprueba el ámbito por separado y responde 404 fuera de él). | NOT VERIFIED |
| RF-011 Estructura del PEI | Parcial | `backend/Eje.cs`, `Objetivo.cs`, `Indicador.cs`, `RiesgoEstrategico.cs`, `tests/ejes_smoke.py` | Vínculos de línea e indicador con el resultado en una prueba. | NOT VERIFIED |
| RF-012 Indicadores estratégicos | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `tests/f2_f3_avance.py` | — | NOT VERIFIED |
| RF-013 Mapa estratégico | Parcial | `backend/MapaEstrategico.cs`, `tests/f1_mapa.py` | Riesgos, líneas y versión visible en un mismo recorrido. | NOT VERIFIED |
| RF-014 Revisión del PEI | Parcial | `backend/FlujoPei*.cs`, `tests/f1_publicacion.py` | Prueba de cada transición y de la autoría de las observaciones. | NOT VERIFIED |
| RF-015 Cambio estratégico justificado | Hecho | `Migrations/0053_cambio_estrategico.sql`, `backend/PeiCambios.cs`, `FlujoPeiRepository.cs`, `PeiRepository.cs`, `frontend/src/app/pei/pei-versiones.ts`, `tests/cambio_estrategico_srs.py` | — (decisiones del equipo: toda revisión del PEI oficial es un cambio estratégico con justificación, elementos, evidencia, diferencias y efectos en POA; solo pasa a la Máxima Autoridad con la ventana abierta; la Máxima Autoridad aprueba o rechaza en firme; Planificación publica aun tras la ventana y hasta entonces rige la versión anterior). | NOT VERIFIED |
| RF-016 Publicación del PEI | Parcial | `backend/FlujoPeiRepository.cs`, `tests/f1_publicacion.py` | Distinguir «aprobada pendiente» de «oficial» en todos los casos. | NOT VERIFIED |
| RF-017 Evaluación estratégica | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `PeiEvaluacionFinal.cs`, `Migrations/0057_evaluacion_final_pei.sql`, `frontend/src/app/pei/pei-evaluacion-final.ts`, `tests/evaluacion_pei_srs.py` | Cierre final con balances por objetivo, riesgos, lecciones y copia de las mediciones consultadas. Prueba HTTP real satisfactoria en Actions `49483388259`, PR #22. Las evaluaciones intermedias no son requisito previo del cierre. | NOT VERIFIED |
| RF-018 Formulación individual | Parcial | `backend/PoaValidacionRemision.cs`, `PoaProductoFlujo.cs`, `tests/f2_f3_avance.py`, `tests/poa_excel_confirmacion.py` | Ficha y medio de verificación exigidos antes de remitir, con borrador parcial recuperable. Falta completar el contexto de producto por área dentro del expediente anual común (RF-002/009). | NOT VERIFIED |
| RF-019 Participación inicial | Hecho | `backend/PoaParticipacionPropuesta.cs`, `Migrations/0048_propuesta_participacion.sql`, `0049_cambio_participantes.sql`, `frontend/src/app/poa/poa-participaciones.ts`, `tests/participacion_srs.py` | — (la propuesta declara la unidad de procedencia; si es otra unidad, su Director da la conformidad antes de elevar). | NOT VERIFIED |
| RF-020 Cambio de participantes | Hecho | `backend/PoaCambioParticipantes.cs`, `Migrations/0049_cambio_participantes.sql`, `frontend/src/app/poa/poa-cambios-participacion.ts`, `conformidades-participacion.ts`, `tests/cambio_participantes_srs.py` | — (decisión del equipo: se aplica sobre la versión aprobada vigente, sin nueva versión; una versión posterior obliga a presentar de nuevo). | NOT VERIFIED |
| RF-021 Presupuesto visible | Parcial | `frontend/src/app/poa/poa-list.ts`, `poa-list.spec.ts` | Prueba HTTP de rechazo de montos en el árbol actual. | NOT VERIFIED |
| RF-022 Programación y cronograma | Parcial | `backend/PoaProgramacionEndpoints.cs`, `Migrations/0017`, `0041` | Validar por regla de indicador (cobertura, tasa, valor final). | NOT VERIFIED |
| RF-023 Revisión del producto | Parcial | `backend/PoaProductoFlujo.cs` (remitir/elevar/aprobar_tecnico/observar/rechazar) | Exclusión del rechazado de la consolidación, probada. | NOT VERIFIED |
| RF-024 Aprobación del POA de área | Parcial | `backend/PoaComposicion.cs` (`enviar`, `aprobar_area`, `devolver`, `rechazar`) | Reaprobación obligatoria si cambia la selección o la versión antes de incorporarla. | NOT VERIFIED |
| RF-025 Versión aprobada del producto | Parcial | `PoaProductoFlujo.cs` crea la versión 1 en `aprobado_tecnico` | Mostrar «seleccionado» frente a «publicado». | NOT VERIFIED |
| RF-026 Consolidación institucional | Parcial | `PoaComposicion.cs` (`consolidar`) | Vista de decisión por área, con productos y versiones. | NOT VERIFIED |
| RF-027 Publicación del POA | Parcial | `PoaComposicion.cs` (`publicar` → `poa_version_oficial`) | Prueba de que la aprobación de un área por sí sola no activa el POA. | NOT VERIFIED |
| RF-028 Borradores | Parcial | `backend/PeiRepository.cs`, `PoaEndpoints.cs` | Eliminar un borrador POA según sus dependencias. | NOT VERIFIED |
| RF-029 Solicitud de modificación | Hecho | `backend/PoaModificaciones.cs`, `Migrations/0050_modificacion_producto.sql`, `frontend/src/app/poa/poa-modificaciones.ts`, `tests/modificacion_srs.py` | — (decisión del equipo: revisa el Director de Área y aprueba y aplica el Director de Planificación, sin la Máxima Autoridad; solo actividades desde la ventana, sin tocar lo ejecutado). El descarte de producto sigue en RF-033. | NOT VERIFIED |
| RF-030 Aplicación de un cambio oficial | Hecho | `PoaModificaciones.cs` (`ApplyModificationAsync`), `PoaAplicarReprogramacion.cs`, `tests/modificacion_srs.py` | — (versión anterior inmutable, numeración consecutiva, decisiones con fecha y actor en el expediente). | NOT VERIFIED |
| RF-031 Composición histórica del POA | Hecho | `PoaModificaciones.cs`, `PoaAplicarReprogramacion.cs`, `tests/modificacion_srs.py` | — (la prueba verifica A1/B1 → A2/B1 → A2/B2 en versiones oficiales consecutivas). | NOT VERIFIED |
| RF-032 Solicitudes simultáneas | Hecho | índice único `poa_modificacion_activa`, `PoaModificaciones.cs`, `tests/modificacion_srs.py` | — (una activa por producto, doble aplicación y base obsoleta → 409; el solicitante actualiza su propuesta; la ejecución convive con el trámite). | NOT VERIFIED |
| RF-033 Exclusión y descarte | Hecho | `backend/PoaDescartes.cs`, `Migrations/0051_descarte_producto.sql`, `frontend/src/app/poa/poa-descartes.ts`, `tests/descarte_srs.py` | — (decisión del equipo: va directo al Director de Planificación, sin Área ni Máxima Autoridad; la exclusión de actividades se hace por modificación ordinaria, RF-029). | NOT VERIFIED |
| RF-034 Alineación en la creación o carga | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py`, `backend/PoaExcelConfirmar.cs` | — (decisión del equipo: cada producto se relaciona con un eje y, si procede, un objetivo de la versión del PEI del POA; la carga Excel conserva el eje que declara la matriz). | NOT VERIFIED |
| RF-035 Comprobación de referencias | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py` | — Señala eje faltante o ajeno a la versión, objetivo de otro eje, ejes u objetivos inactivos, nombres distintos, vigencia y versión posterior; sugiere coincidencias sin asignarlas. Un POA autónomo no queda bloqueado. | NOT VERIFIED |
| RF-036 Resolución de compatibilidad | Hecho | `backend/PoaAlineacion.cs`, `Migrations/0052_alineacion_producto.sql`, `frontend/src/app/poa/poa-alineacion.ts`, `tests/alineacion_srs.py` | — Analista o Director de Planificación resuelven con constancia (equivalencia confirmada, corregido, incompatible, sin correspondencia, inaplicable), sin versión oficial nueva del POA. Probado con el caso real «Eje 4». | NOT VERIFIED |
| RF-037 Avances de actividad | Hecho | `backend/PoaEjecucionEndpoints.cs`, `tests/reprogramacion_srs.py` | — | NOT VERIFIED |
| RF-038 Registro de evidencia | Hecho | `PoaEjecucionEndpoints.cs`, `tests/evidencia_archivo_srs.py` | — | NOT VERIFIED |
| RF-039 Revisión de evidencia | Parcial | `backend/PoaCorrecciones.cs`, `tests/producto_individual.py` | Otros tipos de soporte y ámbitos de revisión. | NOT VERIFIED |
| RF-040 Contexto de ejecución | Hecho | `Migrations/0044_contexto_avance.sql`, `tests/semaforo_srs.py` | — | NOT VERIFIED |
| RF-041 Historial de ejecución | Hecho | `backend/PoaHistorialProducto.cs` (`GET /poas/{id}/productos/{producto}/historial`), `frontend/src/app/poa/poa-historial.ts`, `tests/historial_informe_srs.py` | Documentar la ruta en `contracts/pei.openapi.yaml`. | NOT VERIFIED |
| RF-042 Calendario trimestral | Parcial | `backend/CalendarioEndpoints.cs`, `tests/calendario_srs.py` | Aplicar las ventanas a cada trámite estratégico y operativo. | NOT VERIFIED |
| RF-043 Corrección delimitada | Parcial | `PoaCorrecciones.cs`, `tests/producto_individual.py` | Datos editables distintos de la referencia de evidencia. | NOT VERIFIED |
| RF-044 Solicitudes oportunas tras el cierre | Parcial | `PoaCorrecciones.cs`, `FlujoPeiRepository.cs` | Reprogramaciones tras el cierre. El cambio estratégico ya exige la ventana de solicitudes (RF-015). | NOT VERIFIED |
| RF-045 Cumplimiento individual | Hecho | `tests/semaforo_srs.py` | — | NOT VERIFIED |
| RF-046 Valores no evaluables | Parcial | `tests/semaforo_srs.py` | Reglas de reducción, máximos y medias. | NOT VERIFIED |
| RF-047 Agregación por tipo de meta | Hecho | `backend/InformePoa.cs`, `frontend/src/app/poa/poa-informe.ts`, `tests/informe_poa_srs.py`, `tests/historial_informe_srs.py`, contrato OpenAPI | Acumulativas por unidad, valor final por corte sin suma, ausencia y cero distinguidos. La aceptación aislada amplía los casos de resultados verificados. | NOT VERIFIED |
| RF-048 Semáforo y acción correctiva | Hecho | `tests/semaforo_srs.py`, `tests/producto_individual.py` | — | NOT VERIFIED |
| RF-049 Consolidación anual | Parcial | `Migrations/0024_cierre_anual.sql`, `tests/producto_individual.py` | Reprogramaciones y regularizaciones posteriores al año. | NOT VERIFIED |
| RF-050 Consulta según responsabilidad | Hecho | `backend/SesionInstitucional.cs`, `AlcancePoa.cs`, `Participacion.cs`, `frontend/src/app/auth/session.ts`, `tests/alcance_srs.py`, `tests/participacion_srs.py` | — (decisión del equipo: Superadministrador y Administrador Institucional no consultan expedientes PEI/POA; el Administrador conserva la bitácora). | NOT VERIFIED |
| RF-051 Bandeja de trabajo | Parcial | `backend/Bandeja.cs`, `frontend/src/app/institution-home.ts` | Incluye ya cambios de participantes y conformidades (RF-020). Faltan los pendientes de RF-029/033 cuando existan. | NOT VERIFIED |
| RF-052 Auditoría de operaciones | Parcial | `GET /auditoria`, `frontend/src/app/auth/auditoria.ts` | Vincular solicitud, decisión y versiones en cada evento funcional. | NOT VERIFIED |
| RF-053 Reprogramación | Hecho | `PoaReprogramaciones.cs`, `PoaAplicarReprogramacion.cs`, `tests/reprogramacion_srs.py`, `tests/modificacion_srs.py` | — (al aplicar, los involucrados pasan a la versión nueva del producto). | NOT VERIFIED |
| RF-054 Continuidad entre años | Hecho | `backend/PoaContinuidad.cs`, `tests/continuidad_srs.py` | — | NOT VERIFIED |
| RF-055 Resultado con revisión pendiente | Parcial | `frontend/src/app/poa/poa-ejecucion.ts` | Recorrido del ejemplo de diez actividades. | NOT VERIFIED |
| RF-056 Evidencias pendientes | Parcial | `backend/PoaPendientesCierre.cs` | Intervención específica del aportante. | NOT VERIFIED |
| RF-057 Regularización histórica | Hecho | `tests/producto_individual.py`, `poa-ejecucion.spec.ts` | — | NOT VERIFIED |
| RF-058 Consultas e informes | Parcial | `poa-informe.ts`, API `GET /poas/informe`, `tests/informe_poa_srs.py`, `poa-informe.spec.ts`, `poa-ejecucion.ts`, `pei-seguimiento.ts` | Pantalla de informe vigente con año, trimestre, área, producto, responsable, eje y cumplimiento. Falta integrar la consulta histórica por versión y estado y certificar todas las agrupaciones estratégicas. | NOT VERIFIED |
| RF-059 Recuperación tras desconexión | Parcial | `pei-form.ts`, `poa/mis-actividades.ts`, `poa-programacion.ts` | Solicitudes con ventana vencida y demás formularios POA. | NOT VERIFIED |
| RF-060 PEI sucesor | Hecho | `backend/PeiSucesion.cs`, `tests/f1_publicacion.py` | — | NOT VERIFIED |
| RF-061 Carga desde Excel | Parcial | `MatrizPoaExcel.cs`, `PeiExcelEndpoints.cs`, `PoaExcelAlineacion.cs`, `tests/pei_excel_import_smoke.py`, `tests/poa_excel_confirmacion.py`, `tests/poa_excel_integrada_srs.py` | Carga POA vinculada con selección explícita de eje y objetivo opcional, verificada por HTTP real en Actions `49485393724` (PR #23). Falta certificar el alta coordinada de ambos planes. | NOT VERIFIED |
| RF-062 Validación previa | Parcial | idem, `revision-excel-poa.ts`, `PoaAlineacion.cs` | La carga integrada exige referencias válidas y constancia de Planificación si el eje original difiere; la atomicidad y conservación del origen pasaron en Actions `49485393724`. Falta certificar todas las correspondencias institucionales de las matrices reales. | NOT VERIFIED |

## Bloqueos de aceptación

- El expediente POA de varias áreas requiere cambios estructurales antes de ensayar independencia entre departamentos.
- La administración institucional sin SQL sigue incompleta.
- Las matrices originales requieren aceptación específica; no se sustituyen por libros ficticios.
- Las pruebas con respuestas HTTP simuladas validan la interfaz, no los cálculos ni el aislamiento de la API.

## Orden de ejecución

1. Contrastar primero RF-002/009/018/026 y RF-004/006/008 con sus responsables: condicionan la demo completa.
2. Ejecutar recorridos reales con Analista, Responsable, Director de Área, Director de Planificación, Máxima Autoridad y Auditor en un entorno desechable.
3. Verificar rechazos de ámbito, ventana, versión obsoleta y duplicación.
4. Registrar resultados por requisito; actualizar GAPS solo con la evidencia obtenida.
5. Revisar la interfaz a 390 y 1280 px y con teclado. Conservar capturas y errores.
