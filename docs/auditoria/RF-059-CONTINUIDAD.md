# RF-059 · recuperación de la solicitud de continuidad

Base revisada: `main` en `042366f`. Los PR #30–#41 incorporaron administración,
POA multiárea y otras ampliaciones posteriores a la auditoría inicial. La rama
`codex/auditoria-institucional-004-008` conserva un corte anterior y sus conclusiones
no describen el estado funcional actual. No se incorpora como auditoría vigente.

## Caso encontrado y cambio

La solicitud inicial de continuidad de `poa-continuidad.ts` conservaba sus datos
solo en los controles HTML. Se perdían al recargar la pestaña. Ahora utiliza
`BorradoresLocales`, separado por identidad, institución, rol, área y expediente.
Recuperar la propuesta no hace POST ni confirma una presentación.

Al abrir el expediente se consulta la programación actual. Si el producto dejó de estar
publicado o cambió su versión, el texto se conserva para consulta y el envío queda
bloqueado. La API sigue decidiendo las ventanas, asignaciones y estados. Un rechazo
por ventana cerrada mantiene la propuesta. Un resultado de red incierto se distingue
de un guardado confirmado. Solo la respuesta satisfactoria o el descarte explícito
eliminan la copia local.

El cambio de ámbito cancela las peticiones, retira los datos y deja inactiva la vista
anterior hasta volver a abrir el expediente. Las decisiones sobre solicitudes
existentes no incorporan recuperación en este bloque.

## Pruebas reproducibles

`frontend/src/app/poa/poa-continuidad.spec.ts` cubre:

- Edición real de controles y recuperación sin presentación automática.
- Recuperación tras una respuesta de red incierta; rechazo por ventana y confirmación posterior.
- Separación entre dos cuentas y bloqueo de una versión recuperada obsoleta.
- Cancelación de consultas y eliminación de datos visibles al cambiar de ámbito.
- Conservación visible de una propuesta incompleta aunque ya no haya productos publicados.

Los casos de componente usan HTTP simulado; no acreditan por sí solos autorización
real ni la aceptación integral de RF-059. La verificación con la API pertenece a
los recorridos de integración del PR. Los resultados se registran en su ejecución,
sin atribuirlos a la matriz histórica de 44 hechos y 18 parciales.

Verificación local de este bloque: `npm test -- --watch=false` terminó con
149 pruebas aprobadas en 37 archivos, incluidos los cinco casos de continuidad.
`npm run build` y `git diff --check` terminaron sin errores. Las dependencias se
sincronizaron con `npm ci --no-audit --no-fund` sobre el lockfile de la base actual.
