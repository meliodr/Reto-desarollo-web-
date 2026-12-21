# POA · cierres, continuidad y adjuntos en Chromium

Base revisada: `main` en `6d2d74e`. Requisitos relacionados: RF-038, RF-043,
RF-054 y RF-055 de SRS v1.0. Este bloque amplía la evidencia de interfaz; no
certifica por sí solo todos los criterios de esos requisitos.

## Brecha y cambio

El recorrido avanzado de `tests/f2_f3_interfaz.py` requería
`SISPLAN_CI_INTERNA=1` y una ruta `SISPLAN_MATRIZ_POA`. El trabajo habitual de
Actions no cumplía esas condiciones. Sus datos HTTP ya existían en la base
desechable, pero no se recorrían estas pantallas en Chromium.

La condición pasa a `SISPLAN_CI_DESECHABLE=1`. La lectura de un libro original
sigue disponible cuando se proporciona su ruta. Sin ella, el escenario de
adjuntos usa un contenido sintético de 5 MiB y una constancia de texto para la
presentación desde móvil. No son libros Excel válidos y no se utilizan para
demostrar importación de matrices.

`tests/evidencia_archivo_srs.py` prepara el contenido que registra la API y la
prueba de Chromium contrasta los bytes descargados contra ese mismo original
de ensayo. El límite y el rechazo por exceso siguen comprobándose por HTTP.

Los botones de descarga de `poa-ejecucion.ts` incluyen en su nombre accesible la
versión y referencia del soporte. Permiten distinguir dos archivos de una misma
declaración. La prueba selecciona el nuevo adjunto por ese nombre y contrasta sus
bytes después de presentar y recargar.

## Datos, pasos y resultados exigidos

Planificación consulta los expedientes de la institución ficticia Horizonte.
El Responsable de Área presenta el nuevo soporte en una sesión independiente
con autenticación y MFA de ensayo.

| Expediente y caso | Resultado exigido |
|---|---|
| POA 2001 · RF-055 | Dos declaraciones pendientes se distinguen de una actividad pendiente; se muestra 50 % verificado. |
| POA 2002 · RF-043/055 | Historial de reprogramación rechazada, cinco actos de corrección, referencia original, cierre con declarado/verificado/pendiente y acción correctiva. Se comprueba a 390 y 1280 px, incluidos filtros de semáforo. |
| POA 2003 · RF-054 | La continuidad vinculada identifica producto, meta pendiente y enlace al origen 2002, sin desbordamiento a 390 y 1280 px. |
| POA 2313 · RF-038 | Descargar el soporte a 390 y 1280 px conserva todos sus bytes. |
| Nueva evidencia desde móvil · RF-038 | Un Responsable presenta el archivo, recibe 201, recarga, ve su referencia y descarga la versión 2 exacta con el mismo contenido. |

El control de ancho verifica el desbordamiento horizontal; no sustituye una
revisión visual completa de todas las pantallas ni una auditoría de accesibilidad.

## Verificación

Comando de integración: `bash infra/ci/verificar-f0.sh`. Prepara PostgreSQL,
Keycloak, API y frontend, ejecuta primero los datos HTTP y después
`tests/f2_f3_interfaz.py --modulo poa`. No requiere los Excel originales para
este bloque. Sus resultados se registran en los controles del PR.

Marcadores de éxito: `RF055 Chromium PASS`, `RF054 Chromium PASS`,
`RF038 Chromium PASS`, `RF038 móvil PASS` y `RF043/055 Chromium PASS`.
La sintaxis Python y las pruebas Angular locales no acreditan por sí solas ese
recorrido real de navegador.

Verificación local de este bloque: `npm test -- --watch=false`, 149 pruebas
aprobadas en 37 archivos; `npm run build`, sintaxis de los dos archivos Python
modificados y `git diff --check`, todos sin errores.
