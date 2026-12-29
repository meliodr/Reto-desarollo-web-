# RF-029 · Retirar una composición o una corrección

SRS v1.0, páginas 7 y 8. La [matriz](../GAPS.md) identifica la edición del documento y la diferencia
de RF-024 y RF-026. Se mantiene la decisión institucional de la Máxima Autoridad como límite
para retirar una composición. En RF-043 la decisión definitiva de la solicitud es la autorización
o denegación de la intervención. El editor no puede revocar una autorización ya concedida.

## Ensayo con cuentas ficticias

Usar una instalación de ensayo y el [recorrido de demo](../RECORRIDO-UI.md). Aplicar ambas
migraciones con la API detenida antes de servir la nueva versión. Las migraciones conservan
los expedientes previos. No hace falta reiniciar los datos.

| Momento | Acción | Resultado tras volver a consultar |
|---|---|---|
| Dos áreas con productos técnicos | Cada responsable selecciona sus versiones y remite a Dirección de Área. El primero cancela **Retirar composición** y después confirma. | La cancelación no envía una operación. La retirada cierra solo esa composición y libera las versiones para otro envío. |
| Aprobación de área | Volver a presentar, aprobar ambas áreas y consolidar. El primer responsable retira. | El POA vuelve a formulación. La otra aprobación permanece. La Autoridad no puede aprobar la consolidación anterior. |
| Aprobación institucional | Reenviar y aprobar el área, consolidar otra vez y aprobar institucionalmente. Intentar retirar antes y después de publicar. | Ambas retiradas se rechazan. La versión oficial contiene solo las selecciones autorizadas. |
| Evidencia con solicitud oportuna | En **Correcciones de la evidencia**, solicitar un cambio delimitado. Probar la retirada con motivo antes de remitir y repetir en otro expediente tras remitir. | El historial muestra solicitante, fecha, campo, valor y motivo. Vuelve la tarea que corresponda al soporte original. Se permite otra solicitud si la ventana sigue abierta. |
| Intervención resuelta | Intentar retirar después de denegar, autorizar o validar. Contrastar la evidencia, el archivo y los cierres con la lectura anterior. | Se rechaza la retirada y se conserva el resultado. Una solicitud independiente sigue su trámite. |

## Evidencia técnica

- `tests/formulacion_multi_area_srs.py`, `tests/ejecucion_multi_area_srs.py` y
  `tests/retirada_producto_srs.py` comprueban identidad, área, versión del POA, solicitud
  exacta, reenvío, autoría y conservación de la segunda área. El servidor bloquea la cabecera
  y comprueba el ETag antes de guardar la transición con su composición.
- `tests/producto_individual.py` recorre dos soportes. La retirada ocupa el siguiente paso
  del expediente. La clave única impide que se guarden dos decisiones sobre ese mismo paso.
  La vista de expedientes abiertos excluye el retirado y la revisión efectiva permanece intacta.
- `poa-programacion.spec.ts` y `poa-correcciones.spec.ts` comprueban confirmación, cancelación,
  doble envío, respuestas 409 y 412, y recarga del historial. Para repetir las pruebas integradas
  usar `bash infra/ci/aceptacion-srs.sh` en un entorno desechable según el README.

## Verificación local del 29 de diciembre

PostgreSQL 18 temporal, API .NET 10, emisor de identidad de prueba y datos sintéticos.
Angular pasó 195 pruebas. Se comprobaron el contrato OpenAPI y la compilación de producción.
En Edge se revisaron 24 rutas a nueve anchos de 320 a 1920 píxeles y con zoom nativo al 200 %.
La comprobación automática con axe a 390 y 1280 píxeles no detectó infracciones en las vistas
ensayadas. Tras ajustar los formularios se repitieron ambas retiradas en Edge, con cancelación
y confirmación por teclado y lectura posterior por la API. En Chromium se ensayaron calendario,
observación y publicación del PEI, programación y publicación del POA, consulta de auditor
y aislamiento entre instituciones.

## Acta pendiente del equipo

Registrar fecha, commit, navegador, lector y versión, rol, resultado y responsable de cada
comprobación. Usar datos ficticios y no guardar claves, códigos de acceso ni adjuntos privados.

- [ ] Repartir los roles y repetir el recorrido completo sobre la misma revisión, con el equipo presente.
- [ ] Comprobar con NVDA o Narrador el nombre de cada acción, motivo obligatorio, foco tras
  cancelar, anuncio del resultado o error y lectura del historial al volver a abrir.
- [ ] Alternar solicitante, otro responsable, Dirección de Área, Planificación, Autoridad y
  Auditor. Registrar cualquier combinación de permisos, formulario y estado que falte ejecutar.
- [ ] Contrastar el resultado con la matriz y presentar la diferencia de RF-024 y RF-026 al evaluador.
