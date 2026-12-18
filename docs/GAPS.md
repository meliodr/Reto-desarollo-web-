# Brechas del SRS v1.0 frente a `main`

**18-dic-2026 · [main 3e5d20f](https://github.com/meliodr/Reto-desarollo-web-/commit/3e5d20f) · 62 RF · 33 hechos · 29 parciales.**

> **Revisión posterior al recuento.** La [revisión técnica](REVISION-TECNICA-SRS-2026-12-18.md) reprodujo una discrepancia de semáforo en RF-048 y detectó riesgos de alcance multiárea en RF-010/050. Revisar esas filas antes de la aceptación. Para la limpieza del repositorio, consultar el [inventario de ramas](REVISION-RAMAS-2026-12-18.md).

El recuento anterior era de 28 hechos y 34 parciales. Revisamos los 34 parciales y las restricciones de participación de RF-019 y RF-020. Los otros 26 conservan su clasificación previa. La [matriz de aceptación](AUDITORIA-ACEPTACION-2026-12-15.md) identifica qué se probó y qué requiere una ejecución individual.

| Cambio | Requisitos | Evidencia decisiva |
|---|---|---|
| Parcial → Hecho | RF-011, RF-013, RF-014 | Estructura y mapa por versión, devolución, autoría y publicación del PEI. |
| Parcial → Hecho | RF-018, RF-021, RF-025, RF-027 | Remisión individual, rechazo de montos, versión técnica y publicación institucional del POA. |
| Hecho → Parcial | RF-019, RF-020 | Hay gestión de participantes en POA de una sola área. En un expediente multiárea la API rechaza tanto la propuesta inicial como la solicitud de cambio. |

### Cómo interpretar los estados

- **Hecho** indica que una prueba reproducible cubre el criterio principal. La aceptación integral se registra aparte.
- **Parcial** indica una limitación funcional o evidencia insuficiente para cerrar el criterio principal. Primero se revisa el caso pendiente de la fila.
- **Falta** indica ausencia de implementación del requisito completo. Ninguna fila quedó en esta categoría.

La revisión usa los criterios de [AUDITORIA-SRS-V1.md](AUDITORIA-SRS-V1.md) y [ACEPTACION-SRS-V1.md](ACEPTACION-SRS-V1.md). El PDF original `SRS-v1.0.pdf` (fuente C, SHA-256 registrado `c30f5991…4fc54e8a`) no estaba disponible para cotejo literal. Se inspeccionaron código, pruebas y registros de [Actions 50219832470](https://github.com/meliodr/Reto-desarollo-web-/actions/runs/50219832470) sobre el mismo árbol de archivos que `main`. Las pruebas de aceptación aislada se distinguen de la ejecución normal.

## Orden de trabajo

### Primer paso para los 29 parciales

Cada RF aparece una sola vez en este reparto sugerido. Una prueba puede revelar trabajo adicional.

| Primer paso | Cantidad | Requisitos |
|---|---:|---|
| Ampliar una función con una limitación identificada | 10 | RF-004, RF-005, RF-006, RF-008, RF-019, RF-020, RF-043, RF-058, RF-059, RF-062 |
| Ejecutar o ampliar pruebas antes de cambiar el código | 13 | RF-007, RF-016, RF-023, RF-024, RF-026, RF-039, RF-044, RF-049, RF-051, RF-052, RF-055, RF-056, RF-061 |
| Precisar la regla o el alcance y contrastarlo con el código | 6 | RF-002, RF-009, RF-022, RF-028, RF-042, RF-046 |

### Dependencias por prioridad

| Prioridad | Trabajo que se puede repartir | Qué conviene reutilizar |
|---|---|---|
| Alta | RF-004 y RF-008. Habilitar instituciones, suscripciones y módulos. Acordar qué parámetros y catálogos deben aprobarse y quién decide. | La sesión ya aplica módulos. Mantener separadas la fuente organizacional y las opciones configurables. |
| Alta | RF-005, RF-006, RF-019 y RF-020. Completar directorio, asignaciones y participación por área. Probar RF-007 con historial previo. | Ampliar [Accesos](auditoria/RF-006.md). Las bajas y reactivaciones ya pasan por aprobación. Compartir el directorio con RF-062. |
| Alta | RF-002/009, RF-016, RF-022 a RF-024, RF-026 y RF-028. Priorizar ventanas y reglas de indicadores. Ensayar la vigencia del PEI entre aprobación y publicación y consolidar dos áreas aprobadas. | Formulación separada, selección, publicación y borrado de POA vacío cuentan con pruebas. Reutilizar los mismos casos de cálculo en RF-046. |
| Alta | RF-039, RF-042 a RF-044, RF-046, RF-049 y RF-055/056. Probar plazos, límites de corrección y ajustes posteriores al cierre anual. | Partir del cierre de cuatro trimestres y de las pruebas aisladas de corrección y regularización. |
| Media | RF-041, RF-051/052 y RF-058. Documentar historial, verificar pendientes y trazas y ampliar filtros históricos. | La bandeja ya consulta modificaciones y descartes. El informe vigente tiene filtros por ámbito. |
| Media | RF-059, RF-061/062. Revisar formularios pendientes, selección institucional y Excel multiárea. | La ficha y el descarte recuperan texto. La carga vinculada ya revierte errores de la última fila. |

## Matriz RF

| Requisito | Estado | Código y pruebas | Cobertura y siguiente comprobación |
|---|---|---|---|
| RF-001 Registro de PEI | Hecho | `backend/Pei.cs`, `PeiRepository.cs`, `tests/pei_smoke.py`, `tests/flujo_smoke.py` | `tests/registro_pei_srs.py` verifica por HTTP cuatro/cinco años, rechazos sin alta parcial, estrategia estructurada, borradores e independencia con POA deshabilitado. PASS en Actions `49556958603`; alcance y evidencia en [RF-001](auditoria/RF-001.md). |
| RF-002 Formulación de POA | Parcial | `backend/PoaEndpoints.cs`, `tests/formulacion_autonoma_srs.py`, `tests/formulacion_multi_area_srs.py`, [ficha](auditoria/RF-002.md) | Analista y Responsable formulan sin PEI. Dos áreas comparten un año con acceso separado. Validar la apertura institucional del período antes de permitir formular. |
| RF-003 Auditor consulta evidencias | Hecho | `backend/AccesoInstitucional.cs`, `tests/producto_individual.py` | PEI verificado por HTTP real en Actions `49605579747`: lectura, denegaciones y snapshot intacto. POA cuenta con cobertura histórica condicionada a aceptación aislada; ver [RF-003](auditoria/RF-003.md). |
| RF-004 Alta institucional | Parcial | [RF-004](auditoria/RF-004.md), `backend/SesionInstitucional.cs`, `tests/f0_smoke.py` | Se aplican los módulos ya configurados. Falta que el Superadministrador registre y habilite instituciones, gestione suscripciones, parámetros y módulos desde la aplicación. |
| RF-005 Consulta organizacional | Parcial | [RF-005](auditoria/RF-005.md), `backend/InstitucionEndpoints.cs`, `tests/f0_organizacion.py` | La consulta filtra dependencias por ámbito y lee períodos y unidades. Completar el directorio laboral y la selección entre unidades, coordinada con RF-019/020 y RF-062. |
| RF-006 Administración de acceso | Parcial | [RF-006](auditoria/RF-006.md), `backend/AdministracionAccesoEndpoints.cs`, `tests/acceso_aprobacion_srs.py`, `tests/administracion_acceso_rls.sql` | Administrador solicita y Superadministrador decide sobre bajas y reactivaciones. Extender el flujo a nuevas asignaciones, roles, ámbitos, permisos y responsabilidades. |
| RF-007 Desactivación | Parcial | [RF-007](auditoria/RF-007.md), `backend/SesionInstitucional.cs`, `tests/acceso_aprobacion_srs.py` | El token anterior deja de permitir acceso al POA tras la baja. Comparar autoría, asignaciones, aportes y decisiones antes y después de deshabilitar a un usuario con historial. |
| RF-008 Configuración institucional | Parcial | [RF-008](auditoria/RF-008.md), `backend/CatalogoPeiEndpoints.cs`, `backend/CalendarioEndpoints.cs` | Hay carga DIGEMAPS y calendario. Falta gestionar insumos, unidades y parámetros por institución con consulta a Planificación y aprobación del Superadministrador. Conservar los usos históricos al desactivar valores. |
| RF-009 Períodos y expediente único | Parcial | `backend/Migrations/0029_expediente_poa_anual.sql`, `tests/formulacion_multi_area_srs.py`, `tests/f1_publicacion.py` | POA anual único con dos áreas. El PEI rechaza publicaciones solapadas. Verificar con RF-002 el período autorizado y la transición al sucesor sin perder el histórico. |
| RF-010 Autorización de operaciones | Hecho | `backend/AccesoInstitucional.cs`, `AlcancePoa.cs`, `SesionInstitucional.cs`, RLS en migraciones, `tests/alcance_srs.py` | — (cada subrecurso de `/poas/{id}` comprueba el ámbito por separado y responde 404 fuera de él). |
| RF-011 Estructura del PEI | Hecho | `backend/MapaEstrategico.cs`, `tests/f1_catalogo.py`, `tests/f1_mapa.py` | La carga verifica seis ejes y veinte objetivos con indicadores. El mapa relee el resultado corregido, línea de acción, indicador y riesgos del mismo objetivo. |
| RF-012 Indicadores estratégicos | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `tests/f2_f3_avance.py` | — |
| RF-013 Mapa estratégico | Hecho | `tests/f1_mapa.py`, `tests/f1_interfaz.py`, `frontend/src/app/pei/pei-mapa.html` | La API devuelve el identificador de versión y la jerarquía con riesgos, líneas y resultados. Chromium selecciona la versión 1 desde el historial y consulta su mapa. |
| RF-014 Revisión del PEI | Hecho | `backend/FlujoPeiRepository.cs`, `tests/f0_smoke.py`, `tests/f1_publicacion.py` | Se recorren envío, revisión, devolución, corrección, aprobación y publicación. El historial conserva motivo, autor, fecha y estados. Dos revisiones concurrentes devuelven 200 y 412. |
| RF-015 Cambio estratégico justificado | Hecho | `Migrations/0053_cambio_estrategico.sql`, `backend/PeiCambios.cs`, `FlujoPeiRepository.cs`, `PeiRepository.cs`, `frontend/src/app/pei/pei-versiones.ts`, `tests/cambio_estrategico_srs.py` | — (decisiones del equipo: toda revisión del PEI oficial es un cambio estratégico con justificación, elementos, evidencia, diferencias y efectos en POA; solo pasa a la Máxima Autoridad con la ventana abierta; la Máxima Autoridad aprueba o rechaza en firme; Planificación publica aun tras la ventana y hasta entonces rige la versión anterior). |
| RF-016 Publicación del PEI | Parcial | `tests/f1_publicacion.py`, `tests/cambio_estrategico_srs.py` | La publicación se restringe por rol y vigencia. Reejecutar el caso aislado que consulta la lista oficial entre aprobación y publicación de la revisión. |
| RF-017 Evaluación estratégica | Hecho | `backend/SeguimientoPeiEndpoints.cs`, `PeiEvaluacionFinal.cs`, `Migrations/0057_evaluacion_final_pei.sql`, `frontend/src/app/pei/pei-evaluacion-final.ts`, `tests/evaluacion_pei_srs.py` | Cierre final con balances por objetivo, riesgos, lecciones y copia de las mediciones consultadas. Prueba HTTP real satisfactoria en Actions `49483388259`, PR #22. Las evaluaciones intermedias no son requisito previo del cierre. |
| RF-018 Formulación individual | Hecho | `backend/PoaValidacionRemision.cs`, `tests/f2_f3_avance.py`, `tests/formulacion_multi_area_srs.py` | Una ficha incompleta conserva el borrador. La remisión exige responsable, descripción y medio de verificación. Se releen tareas e indicador y se publica un producto sin arrastrar el borrador de otra área. |
| RF-019 Participación inicial | Parcial | `backend/PoaParticipacionPropuesta.cs`, `tests/participacion_srs.py` | Funciona la propuesta y conformidad entre unidades en POA de una sola área. El servidor bloquea la propuesta en POA multiárea. Adaptar el ámbito al producto con RF-005. |
| RF-020 Cambio de participantes | Parcial | `backend/PoaCambioParticipantes.cs`, `tests/cambio_participantes_srs.py` | Existe el trámite sobre la versión vigente en POA de una sola área. Habilitar cambios en POA multiárea sin perder la conformidad de la unidad de origen ni la autoría previa. |
| RF-021 Presupuesto visible | Hecho | `backend/PoaEndpoints.cs`, `tests/flujo_smoke.py`, `tests/f0_interfaz.py`, `frontend/src/app/poa/poa-list.spec.ts` | La API rechaza importes, incluido cero, con 422 y devuelve presupuesto nulo. Chromium muestra «Por definir». Angular cubre la ocultación de un importe histórico simulado. |
| RF-022 Programación y cronograma | Parcial | `backend/PoaProgramacionEndpoints.cs`, `tests/f2_f3_avance.py` | Se distinguen cero y vacío en doce meses y se exige suma acumulativa o último valor. Precisar con RF-046 cuándo corresponden esas reglas a coberturas y tasas y probar los cortes trimestrales. |
| RF-023 Revisión del producto | Parcial | `backend/PoaProductoFlujo.cs`, `tests/f2_f3_avance.py` | Existen observación motivada, corrección, elevación, aprobación técnica y rechazo. Comprobar el historial por producto con responsables de Área y Planificación, incluidos motivos y actores de rechazo. |
| RF-024 Aprobación del POA de área | Parcial | `backend/PoaComposicion.cs`, `tests/formulacion_multi_area_srs.py` | La Autoridad devuelve y aprueba por área. Ensayar el cambio de versión durante la revisión y exigir nueva presentación antes de consolidar. |
| RF-025 Versión aprobada del producto | Hecho | `backend/PoaProductoFlujo.cs`, `tests/producto_individual.py`, `tests/f2_f3_avance.py`, `frontend/src/app/poa/poa-programacion.spec.ts` | La aprobación técnica crea la versión 1 y el borrador queda sin versión. La selección descarta versiones obsoletas. El área aprobada aún carece de versión oficial del POA. Al publicar se conserva el identificador técnico seleccionado. |
| RF-026 Consolidación institucional | Parcial | `backend/PoaComposicion.cs`, `tests/formulacion_multi_area_srs.py` | La consulta reúne composiciones aprobadas y bloquea decisiones pendientes. Probar dos áreas aprobadas a la vez y cotejar ambas versiones en la publicación y el cierre. |
| RF-027 Publicación del POA | Hecho | `backend/PoaComposicion.cs`, `tests/f2_f3_avance.py`, `tests/formulacion_multi_area_srs.py` | La aprobación de área aún no crea versión oficial. Publicar anticipadamente da 409. Tras consolidar y aprobar institucionalmente, la versión 1 incluye solo lo seleccionado. El cierre excluye el borrador. |
| RF-028 Borradores | Parcial | `backend/PoaProgramacionEndpoints.cs`, `frontend/src/app/poa/poa-programacion.ts`, `tests/f2_f3_avance.py` | El POA vacío se elimina con revisión vigente. Con productos o publicado se bloquea. Verificar dependencias multiárea y precisar el alcance del borrado de PEI, sin ruta equivalente localizada. |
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
| RF-039 Revisión de evidencia | Parcial | `backend/PoaCorrecciones.cs`, `tests/producto_individual.py`, `frontend/src/app/poa/poa-ejecucion.spec.ts` | Hay revisión de evidencias y actualización de la vista. Probar por tipo de soporte quién puede observar, corregir y validar dentro y fuera del área. |
| RF-040 Contexto de ejecución | Hecho | `Migrations/0044_contexto_avance.sql`, `tests/semaforo_srs.py` | — |
| RF-041 Historial de ejecución | Hecho | `backend/PoaHistorialProducto.cs` (`GET /poas/{id}/productos/{producto}/historial`), `frontend/src/app/poa/poa-historial.ts`, `tests/historial_informe_srs.py` | Documentar la ruta en `contracts/pei.openapi.yaml`. |
| RF-042 Calendario trimestral | Parcial | `backend/CalendarioEndpoints.cs`, `tests/calendario_srs.py` | El calendario considera feriados y separa propuesta y aprobación. Probar cada trámite antes, en el límite y después de las ventanas, con zona horaria explícita. |
| RF-043 Corrección delimitada | Parcial | `backend/PoaCorrecciones.cs`, `tests/producto_individual.py` | La corrección de una referencia sigue un expediente de cinco pasos. Delimitar otros campos corregibles y probar el rechazo de cambios fuera de lo autorizado. |
| RF-044 Solicitudes oportunas tras el cierre | Parcial | `backend/PoaReprogramaciones.cs`, `backend/PoaAplicarReprogramacion.cs`, `tests/reprogramacion_srs.py`, `tests/cambio_estrategico_srs.py` | Ya se comprueban la ventana de origen y el cierre de destino. Probar una reprogramación oportuna resuelta tras cerrar el origen, una tardía y otra con destino cerrado. |
| RF-045 Cumplimiento individual | Hecho | `tests/semaforo_srs.py` | — |
| RF-046 Valores no evaluables | Parcial | `backend/InformePoa.cs`, `tests/informe_poa_srs.py`, `tests/semaforo_srs.py` | El informe separa ausencia de programación y falta de declaración. Definir y probar con RF-022 el tratamiento de reducción, máximos y medias, incluido cuándo no evaluar. |
| RF-047 Agregación por tipo de meta | Hecho | `backend/InformePoa.cs`, `frontend/src/app/poa/poa-informe.ts`, `tests/informe_poa_srs.py`, `tests/historial_informe_srs.py`, contrato OpenAPI | Acumulativas por unidad, valor final por corte sin suma, ausencia y cero distinguidos. La aceptación aislada amplía los casos de resultados verificados. |
| RF-048 Semáforo y acción correctiva | Hecho | `tests/semaforo_srs.py`, `tests/producto_individual.py` | — |
| RF-049 Consolidación anual | Parcial | `backend/PoaEjecucionEndpoints.cs`, `tests/producto_individual.py` | El consolidado exige cuatro cierres, conserva el original y rechaza duplicación. Verificar el efecto anual separado de reprogramaciones y regularizaciones posteriores. |
| RF-050 Consulta según responsabilidad | Hecho | `backend/SesionInstitucional.cs`, `AlcancePoa.cs`, `Participacion.cs`, `frontend/src/app/auth/session.ts`, `tests/alcance_srs.py`, `tests/participacion_srs.py` | — (decisión del equipo: Superadministrador y Administrador Institucional no consultan expedientes PEI/POA; el Administrador conserva la bitácora). |
| RF-051 Bandeja de trabajo | Parcial | `backend/Bandeja.cs`, `frontend/src/app/cuenta/avisos.ts`, `tests/modificacion_srs.py`, `tests/descarte_srs.py` | La bandeja incluye modificaciones y descartes. Reejecutar RF-029/033 y verificar destinatario, ámbito, vencimiento y retirada o traslado de cada pendiente al decidir. |
| RF-052 Auditoría de operaciones | Parcial | `backend/InstitucionEndpoints.cs`, `backend/Migrations/0062_gestion_acceso.sql`, `frontend/src/app/auth/auditoria.ts` | La bitácora lista eventos y permite comparar campos. Trazar por trámite la solicitud, decisión, actor, fecha y versiones de origen y destino cuando proceda. |
| RF-053 Reprogramación | Hecho | `PoaReprogramaciones.cs`, `PoaAplicarReprogramacion.cs`, `tests/reprogramacion_srs.py`, `tests/modificacion_srs.py` | — (al aplicar, los involucrados pasan a la versión nueva del producto). |
| RF-054 Continuidad entre años | Hecho | `backend/PoaContinuidad.cs`, `tests/continuidad_srs.py` | — |
| RF-055 Resultado con revisión pendiente | Parcial | `frontend/src/app/poa/poa-ejecucion.spec.ts`, `tests/f2_f3_interfaz.py`, `tests/producto_individual.py` | Angular cubre 10 declaradas, 9 verificadas y 1 pendiente. Repetir con datos persistidos y dos soportes del mismo avance para descartar doble cómputo. |
| RF-056 Evidencias pendientes | Parcial | `backend/PoaPendientesCierre.cs`, `backend/Bandeja.cs`, `tests/producto_individual.py` | Existe la consulta de pendientes por cierre y un caso de corrección por el aportante autorizado. Reejecutar el traslado al año siguiente, el rechazo en otro soporte y la salida de la bandeja tras resolver. |
| RF-057 Regularización histórica | Hecho | `tests/producto_individual.py`, `poa-ejecucion.spec.ts` | — |
| RF-058 Consultas e informes | Parcial | `backend/InformePoa.cs`, `frontend/src/app/poa/poa-informe.ts`, `tests/informe_poa_srs.py` | El informe vigente filtra por año, trimestre, área, producto, responsable, eje y semáforo. Integrar las consultas por versión histórica y estado y verificar agrupaciones estratégicas. |
| RF-059 Recuperación tras desconexión | Parcial | `tests/f1_interfaz.py`, `frontend/src/app/poa/poa-programacion.spec.ts`, `frontend/src/app/poa/poa-descartes.spec.ts` | Se recupera la visión PEI, la ficha y el texto del descarte sin envío automático, incluso con ventana de descarte vencida. Revisar modificaciones y reprogramaciones, cambios de versión y recuperación de adjuntos. |
| RF-060 PEI sucesor | Hecho | `backend/PeiSucesion.cs`, `tests/f1_publicacion.py` | — |
| RF-061 Carga desde Excel | Parcial | `backend/PoaExcelEndpoints.cs`, `backend/PoaExcelConfirmar.cs`, `tests/pei_excel_import_smoke.py`, `tests/poa_excel_integrada_srs.py` | Existen carga PEI y POA vinculado con selección de eje y objetivo opcional. Verificar alta coordinada y matrices originales. La API bloquea revisión y confirmación del Excel en POA multiárea. |
| RF-062 Validación previa | Parcial | `backend/MatrizPoaExcel.cs`, `frontend/src/app/poa/revision-excel-poa.ts`, `tests/poa_excel_confirmacion.py`, `tests/poa_excel_integrada_srs.py` | La revisión integrada conserva origen, corrección y motivo. Un error en la última fila revierte toda la carga. Cotejar responsables, involucrados y unidades contra el directorio de RF-005 en las matrices originales. |

## Requisitos no funcionales

El SRS v1.0 no define RNF medibles. Los dos RNF de la fuente A (`SRS_SISPLAN.pdf`) son históricos y no se reactivan. Se mantienen los controles explícitos de permisos, aislamiento por institución (RLS), MFA y auditoría. No se inventan umbrales.

## Exclusiones (SRS v1.0 §1)

Montos y ejecución presupuestaria, compras/PACC, M05, proyectos independientes, campos personalizados, importaciones distintas de RF-061 y exportación de informes. La rama `feat/avances-poa-revision` (exportación del informe POA a Excel) choca con esta exclusión y no está en `main`.
