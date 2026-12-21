# SISPLAN · guía del equipo

Contrato: SRS-v1.0.pdf, no el revisado v2. SHA-256: `c30f599154d394378a2183f605beed35587bf42116e3e16347d17a214fc54e8a`.

La base compartida es `main`. Actualicen un checkout limpio con `git switch main` y `git pull --ff-only origin main` si `origin` apunta al repositorio del equipo. Si usan un fork, elijan el remoto del equipo. Consulten la [cobertura vigente](GAPS.md) y el [punto de entrega](HANDOFF.md) antes de cambiar un requisito. La [auditoría inicial](AUDITORIA-SRS-V1.md) conserva el estado de su fecha.

## Reparto sugerido

1. Permisos (RF-010/050). Probar Involucrado con una actividad propia y otra ajena. Denegar historial completo y escritura sin permiso explícito. Comité no sustituye a Involucrado.
2. PEI y Excel (RF-060–062). Verificar que una fila inválida no deje datos parciales y que el sucesor no herede mediciones.
3. POA (RF-053/054). Comparar saldos antes y después de reprogramar; conservar el período de origen y evitar duplicar el avance.
4. Ejecución (RF-037–049/055–057). Comparar evidencia pendiente, cierre original y regularización posterior, incluidas metas no acumulativas.
5. Consultas (RF-051/052/058/059). Verificar filtros combinados, trazas y recuperación sin envío automático. Comparar totales con filas visibles por institución y rol.

Por caso anotar RF, rol, datos iniciales, pasos, resultado esperado y real, commit y prueba reproducible. No compartir tokens ni credenciales.

## Verificación

Desde un clon con historial Git completo, Docker Compose y las matrices originales:

```sh
export SISPLAN_MATRIZ_POA="$HOME/Downloads/POA TI 2026 V2.xlsx"
export SISPLAN_MATRIZ_PEI="$HOME/Downloads/Ejes y Objetivos DIGEMAPS.xlsx"
bash infra/ci/aceptacion-srs.sh
```

El script elimina sus propios volúmenes al salir. No apuntar las pruebas a la demo. El PDF no fija umbrales de rendimiento; no inventar criterios de aceptación.

### Resultados esperados con los archivos de referencia

Ajusten las dos rutas si el navegador añadió un sufijo al nombre del archivo. La verificación coteja las huellas SHA-256 de ambos libros. Los archivos se montan en modo de solo lectura.

1. El analista revisa la matriz del PEI. Las filas omitidas, duplicadas o nulas se rechazan sin crear ejes. Un libro de control comprueba bloques combinados con y sin encabezado, una fila ambigua y códigos duplicados.
2. El analista carga el POA de 2026. Se mantienen las 11 filas y se señalan los dos códigos 8. Se exige justificar el destino, resolver las referencias del directorio simulado y corregir las actividades vacías, las unidades y la programación. Un fallo al final deja el expediente sin productos parciales.
3. Tras las correcciones de ensayo, el POA queda en borrador. En el recorrido de alineación se incorpora el PEI desde su propio Excel, se completan las transiciones ordinarias de prueba y se vincula el POA a esa versión publicada. Se verifican 6 ejes, 20 objetivos y 11 productos. Las sugerencias requieren decisión expresa y dejan constancia en auditoría.

Busquen las líneas `RF061-062 PEI`, `RF061/062: matrices originales coordinadas` y `RF034-036` en la salida. GitHub Actions usa datos de prueba sin las matrices privadas. Las identidades simuladas sirven para comprobar permisos y correspondencias, sin validar asignaciones laborales reales.
