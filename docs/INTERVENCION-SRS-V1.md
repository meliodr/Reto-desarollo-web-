# SISPLAN — primer corte de contraste con el PDF

Base de integración: PR #6, `53c98a9b3504d4b499446078a5eb801f3294ddae`, rama `feat/sisplan-srs-v1`. Referencia: `~/Downloads/SRS-v1.0.pdf`. Se conservó el tablero y la identidad visual, no se modificó el remoto ni se integraron PR.

Criterio del proyecto: `SRS-v1.0.pdf` es la referencia que prevalece si el SRS anterior o la implementación contradicen el PDF. El presupuesto «Por definir» y el flujo PEI sin paso obligatorio de comité se ajustaron contra ese contrato, preservando los históricos.

| PDF | Evidencia en el repo | Estado |
|---|---|---|
| RF-058 · Filtros de consulta | Seguimiento de PEI ya filtraba por eje y año. Se agregó estado del intento vigente después de agrupar, conservando los intentos anteriores y conciliando el contador filtrado. | Parcial: se verificó el recorrido del filtro; no equivale a implementar todos los informes. |
| RF-014 · Revisión y publicación del PEI | La Máxima Autoridad recibe el PEI después de la revisión del Director sin pasar por comité. Una validación histórica no bloquea el flujo. | Verificado con API autenticada. |
| RF-021 · Presupuesto | El producto muestra «Por definir» y la API rechaza montos, incluidos cero y montos positivos. Los importes históricos no se borran ni se exponen. | Verificado con pruebas Angular y API autenticada. |
| RF-018, RF-022–027 · Programación y aprobación | `backend/PoaProgramacionEndpoints.cs` transita el POA completo y requiere actividad en todos sus productos al enviar. El PDF permite remisión individual y exige programación mensual y composición por versiones. | Parcial: no confundir el flujo de plan completo con aprobación individual. |
| RF-061–062 · Excel | El README acredita carga DIGEMAPS; `docs/plan-sisplan/15-AVANCE-F2-F3.md` documenta conciliación de filas de una matriz POA, no un flujo de carga POA terminado. | No verificado para POA de extremo a extremo. |
| RF-037–049 y RF-055–057 · Ejecución y cierre | El primer corte documenta mediciones PEI y evidencia HTTPS. | Queda por comprobar e implementar la ejecución operativa, el cierre verificable y la regularización según el PDF; medir el PEI no los sustituye. |

Verificación local: compilación de Angular, 49 pruebas Angular (incluye filtro), compilación de API con .NET 10 en Docker y `git diff --check`. Pasaron los recorridos HTTP de flujo general, F2 (POA) y F3 (PEI) con PostgreSQL aislado y tokens de Keycloak. No se ejecutó la CI completa. Tabla inicial; no es una certificación de los 62 requisitos.