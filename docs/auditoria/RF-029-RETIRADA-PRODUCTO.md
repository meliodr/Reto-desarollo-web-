# RF-029 · retirada de la aprobación inicial de un producto

Fuente: SRS-v1.0.pdf, páginas 7–8, SHA-256
`c30f599154d394378a2183f605beed35587bf42116e3e16347d17a214fc54e8a`.
Base revisada: `main` en `f30859a`.

La cláusula común de RF-029 incluye la aprobación inicial entre los expedientes
de solicitud. Permite al solicitante retirar antes de la resolución definitiva
si no produjo efectos oficiales. La revisión anterior había comprobado la retirada
de modificaciones ordinarias, pero no cerraba esta cláusula para todos los flujos.

## Fallo y cambio

`PoaProductoFlujo.cs` rechazaba `retirar` como acción inválida. Ahora la persona
que hizo la última remisión puede devolver el producto a borrador mientras está
en revisión de Área, revisión técnica u observado, siempre que no exista una
versión técnica. Puede editar y remitir de nuevo sin borrar el historial.

La identidad de la última remisión se consulta en `poa_revision_producto`, la
proyección inmutable de auditoría. No se confunde al solicitante con el responsable
principal del producto. Una nueva remisión cambia la identidad habilitada para
retirar. Se siguen comprobando rol, institución, área, estado y ETag; la decisión
se ejecuta bajo el mismo bloqueo transaccional del POA que las demás transiciones.

La programación devuelve `puedeRetirar` para la membresía que consulta. La pantalla
ofrece la acción solo cuando procede y pide confirmación. El servidor comprueba
de nuevo las condiciones al recibirla. La retirada conserva autor, fecha, estado
anterior y motivo en el historial existente, y no modifica otros productos ni
crea una versión oficial. No requiere migrar ni eliminar datos.

## Pruebas y datos

`tests/retirada_producto_srs.py` usa el POA 2008 de la institución ficticia
Horizonte, con dos productos. El Responsable (`05`) presenta; Dirección de Área
(`06`) y Dirección de Planificación (`03`) revisan. El Analista (`04`) sirve para
contrastar una identidad distinta y una nueva remisión. Se exige:

- Denegación a otra persona y área, y exclusión de otra institución.
- Retirada desde revisión de Área, revisión técnica y observado, sin versión técnica.
- Rechazo de ETag ausente u obsoleto y de una retirada repetida.
- Conservación exacta del producto independiente, incluso después de aprobarlo técnicamente.
- Cambio de solicitante tras una nueva remisión y cuatro retiradas con autor y fecha.
- Conservación de las observaciones anteriores; denegación tras aprobación técnica y publicación.

`poa-programacion.spec.ts` comprueba el botón real, cancelación de confirmación,
rechazo 412 sin mostrar éxito ni cambiar estado, recarga y retirada confirmada con
el ETag actualizado. Usa HTTP simulado y no acredita la autorización de la API.

`tests/f2_f3_interfaz.py` comprueba en Chromium la cancelación, confirmación,
relectura del borrador y nueva remisión desde la pantalla del Analista.

## Resultado y pendientes

Verificación local: 150 pruebas Angular en 37 archivos, `npm run build`, sintaxis
de los tres archivos Python y `git diff --check` sin errores. La API .NET y el
recorrido HTTP no se ejecutaron en Windows: su resultado se registra en los
controles del PR mediante `bash infra/ci/verificar-f0.sh`.

Este caso cierra la retirada inicial de producto; RF-029 sigue parcial hasta
verificar y completar la retirada en los restantes expedientes de aprobación
inicial del PEI, composiciones del POA y corrección de evidencias. No se atribuye
a este PR el cierre de esos flujos.
