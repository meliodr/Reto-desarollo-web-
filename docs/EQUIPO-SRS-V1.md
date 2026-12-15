# SISPLAN · guía del equipo

Contrato: SRS-v1.0.pdf, no el revisado v2. SHA-256: `c30f599154d394378a2183f605beed35587bf42116e3e16347d17a214fc54e8a`.

La base compartida es `main`; los PR #18–#23 ya están fusionados. Actualicen un checkout limpio con `git switch main` y `git pull --ff-only origin main`, y creen una rama por requisito. No hace falta reanudar el chat del agente ni recuperar cambios locales. El [punto de entrega](HANDOFF.md) identifica la base verificada y los pendientes que puede tomar cada integrante. El portal anterior no refleja este código. La [matriz](AUDITORIA-SRS-V1.md) es un inventario inicial, no 62 aprobaciones. Contrasten cada fila con la [bitácora de pruebas](ACEPTACION-SRS-V1.md) y las actualizaciones de [GAPS.md](GAPS.md).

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
