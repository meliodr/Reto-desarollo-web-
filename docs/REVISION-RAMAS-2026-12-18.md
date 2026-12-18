# SISPLAN · Revisión de ramas del 18 de diciembre de 2026

Base [`origin/main` en `3e5d20ff`](https://github.com/meliodr/Reto-desarollo-web-/commit/3e5d20ff63f200a9444a4a7802f2f59dcbc9e6e4). Se revisaron **35 ramas remotas de trabajo** después de actualizar las referencias. No había PR abiertos. Se excluyen `main` y el alias `origin/HEAD`. No se borró ninguna rama.

**Recomendación**. Podar primero las 13 ramas incluidas en el historial. En una segunda tanda, retirar las 19 integradas con otro identificador si el equipo ya no necesita conservar sus commits individuales como referencias de rama. Mantener tres hasta resolver el destino de su contenido.

## Conservar por ahora

| Rama y último commit | Evidencia | Decisión |
|---|---|---|
| `codex/auditoria-institucional-004-008` · [`577301d1`](https://github.com/meliodr/Reto-desarollo-web-/commit/577301d1) | Sin PR asociado. Contiene cinco fichas y dos matrices. El diagnóstico sobre la falta de aprobación de accesos quedó superado por el PR #34. | Conservar hasta integrar las fichas revisadas de la rama local `docs/matriz-srs-18-diciembre`. No reemplazar la matriz vigente con la antigua. |
| `feat/sisplan-flow-v4` · [`6ada87eb`](https://github.com/meliodr/Reto-desarollo-web-/commit/6ada87eb) | [PR #4](https://github.com/meliodr/Reto-desarollo-web-/pull/4) cerrado. Conserva cambios de navegación y pruebas del inicio por módulos anteriores al rediseño. | Comparar `frontend/src/app/institution-home.spec.ts` con las pruebas actuales. Recuperar casos útiles o archivar la referencia. |
| `feat/avances-poa-revision` · [`c5165ba3`](https://github.com/meliodr/Reto-desarollo-web-/commit/c5165ba3) | [PR #7](https://github.com/meliodr/Reto-desarollo-web-/pull/7) cerrado. Incluye avances, evidencias, informe y descarga Excel. La [exclusión del SRS §1](GAPS.md) afecta a la exportación. | Revisar pruebas de correcciones e informes frente a RF-039/043/058. Evitar integrar la rama completa. Archivar antes de retirarla si conserva material útil. |

La simulación de integración de estas tres ramas con `git merge-tree --write-tree` produjo conflictos con la base actual. No se modificó el árbol de trabajo. La rama local de documentación contiene trabajo pendiente y queda fuera de la poda.

## Primera tanda · 13 ramas con historial integrado

Se comprobó que cada punta es antecesora de `origin/main`. Aunque los PR #5 y #6 se cerraron sin fusión directa, sus commits están en el historial actual.

| Rama remota | Último commit revisado | PR | Integración en main |
|---|---|---|---|
| `feat/primer-incremento-pei` | [`ef817420`](https://github.com/meliodr/Reto-desarollo-web-/commit/ef817420) | [#1](https://github.com/meliodr/Reto-desarollo-web-/pull/1) | [`e5d134ba`](https://github.com/meliodr/Reto-desarollo-web-/commit/e5d134ba) |
| `feat/f0-base-institucional` | [`eea0d635`](https://github.com/meliodr/Reto-desarollo-web-/commit/eea0d635) | [#2](https://github.com/meliodr/Reto-desarollo-web-/pull/2) | [`ef817420`](https://github.com/meliodr/Reto-desarollo-web-/commit/ef817420) |
| `feat/f1-pei-publicacion` | [`45e5d12b`](https://github.com/meliodr/Reto-desarollo-web-/commit/45e5d12b) | [#3](https://github.com/meliodr/Reto-desarollo-web-/pull/3) | [`eea0d635`](https://github.com/meliodr/Reto-desarollo-web-/commit/eea0d635) |
| `fix/poa-enlace-version-pei` | [`f07ad7dc`](https://github.com/meliodr/Reto-desarollo-web-/commit/f07ad7dc) | [#5](https://github.com/meliodr/Reto-desarollo-web-/pull/5) | Por otra integración |
| `feat/f2-f3-avance` | [`53c98a9b`](https://github.com/meliodr/Reto-desarollo-web-/commit/53c98a9b) | [#6](https://github.com/meliodr/Reto-desarollo-web-/pull/6) | Por otra integración |
| `feat/sisplan-srs-v1` | [`384cd7cf`](https://github.com/meliodr/Reto-desarollo-web-/commit/384cd7cf) | [#8](https://github.com/meliodr/Reto-desarollo-web-/pull/8) | [`c7d2096d`](https://github.com/meliodr/Reto-desarollo-web-/commit/c7d2096d) |
| `feat/tablero-institucional` | [`80df03c8`](https://github.com/meliodr/Reto-desarollo-web-/commit/80df03c8) | [#9](https://github.com/meliodr/Reto-desarollo-web-/pull/9) | [`f80f56de`](https://github.com/meliodr/Reto-desarollo-web-/commit/f80f56de) |
| `feat/bandeja-funcional` | [`3bdcdda8`](https://github.com/meliodr/Reto-desarollo-web-/commit/3bdcdda8) | [#10](https://github.com/meliodr/Reto-desarollo-web-/pull/10) | [`dd88c024`](https://github.com/meliodr/Reto-desarollo-web-/commit/dd88c024) |
| `feat/seguimiento-funcional` | [`38674930`](https://github.com/meliodr/Reto-desarollo-web-/commit/38674930) | [#11](https://github.com/meliodr/Reto-desarollo-web-/pull/11) | [`43c3d703`](https://github.com/meliodr/Reto-desarollo-web-/commit/43c3d703) |
| `feat/completar-gaps` | [`c318912b`](https://github.com/meliodr/Reto-desarollo-web-/commit/c318912b) | [#12](https://github.com/meliodr/Reto-desarollo-web-/pull/12) | [`c5ad8223`](https://github.com/meliodr/Reto-desarollo-web-/commit/c5ad8223) |
| `feat/bloque-9-poa` | [`40ed971e`](https://github.com/meliodr/Reto-desarollo-web-/commit/40ed971e) | [#13](https://github.com/meliodr/Reto-desarollo-web-/pull/13) | [`c0aaf016`](https://github.com/meliodr/Reto-desarollo-web-/commit/c0aaf016) |
| `feat/rediseno-ui` | [`1a33fbbf`](https://github.com/meliodr/Reto-desarollo-web-/commit/1a33fbbf) | [#33](https://github.com/meliodr/Reto-desarollo-web-/pull/33) | [`0525466c`](https://github.com/meliodr/Reto-desarollo-web-/commit/0525466c) |
| `feat/poa-accesos-cristal` | [`6f706726`](https://github.com/meliodr/Reto-desarollo-web-/commit/6f706726) | [#34](https://github.com/meliodr/Reto-desarollo-web-/pull/34) | [`3e5d20ff`](https://github.com/meliodr/Reto-desarollo-web-/commit/3e5d20ff) |

## Segunda tanda · 19 ramas con contenido integrado

En los PR #14 a #32 se verificaron tres condiciones. GitHub registra el PR como integrado, la punta actual coincide con la última revisión del PR y su árbol completo de archivos es idéntico al del commit de integración. Ese commit está en el historial de `main`. Las diferencias con el estado actual de `main` incluyen cambios posteriores del equipo.

| Rama remota | Último commit revisado | PR | Integración en main |
|---|---|---|---|
| `codex/rf062-revision-excel` | [`fd2a58c0`](https://github.com/meliodr/Reto-desarollo-web-/commit/fd2a58c0) | [#14](https://github.com/meliodr/Reto-desarollo-web-/pull/14) | [`40967027`](https://github.com/meliodr/Reto-desarollo-web-/commit/40967027) |
| `codex/rf025-seleccion-vigente` | [`eaa20cc5`](https://github.com/meliodr/Reto-desarollo-web-/commit/eaa20cc5) | [#15](https://github.com/meliodr/Reto-desarollo-web-/pull/15) | [`22771e45`](https://github.com/meliodr/Reto-desarollo-web-/commit/22771e45) |
| `codex/rf023-edicion-producto` | [`d397bc86`](https://github.com/meliodr/Reto-desarollo-web-/commit/d397bc86) | [#16](https://github.com/meliodr/Reto-desarollo-web-/pull/16) | [`9c82bb07`](https://github.com/meliodr/Reto-desarollo-web-/commit/9c82bb07) |
| `codex/rf057-cierre-original` | [`8867336f`](https://github.com/meliodr/Reto-desarollo-web-/commit/8867336f) | [#17](https://github.com/meliodr/Reto-desarollo-web-/pull/17) | [`89e3d777`](https://github.com/meliodr/Reto-desarollo-web-/commit/89e3d777) |
| `feat/cierre-formulacion-srs` | [`0ddf21c2`](https://github.com/meliodr/Reto-desarollo-web-/commit/0ddf21c2) | [#18](https://github.com/meliodr/Reto-desarollo-web-/pull/18) | [`9a6c4cac`](https://github.com/meliodr/Reto-desarollo-web-/commit/9a6c4cac) |
| `feat/informes-poa-srs` | [`00d74843`](https://github.com/meliodr/Reto-desarollo-web-/commit/00d74843) | [#19](https://github.com/meliodr/Reto-desarollo-web-/pull/19) | [`3eb65d67`](https://github.com/meliodr/Reto-desarollo-web-/commit/3eb65d67) |
| `feat/recuperacion-poa-srs` | [`95e0f31a`](https://github.com/meliodr/Reto-desarollo-web-/commit/95e0f31a) | [#20](https://github.com/meliodr/Reto-desarollo-web-/pull/20) | [`cd3fef92`](https://github.com/meliodr/Reto-desarollo-web-/commit/cd3fef92) |
| `fix/interfaz-programacion-poa` | [`49995523`](https://github.com/meliodr/Reto-desarollo-web-/commit/49995523) | [#21](https://github.com/meliodr/Reto-desarollo-web-/pull/21) | [`d3478629`](https://github.com/meliodr/Reto-desarollo-web-/commit/d3478629) |
| `feat/evaluacion-final-pei` | [`303a2412`](https://github.com/meliodr/Reto-desarollo-web-/commit/303a2412) | [#22](https://github.com/meliodr/Reto-desarollo-web-/pull/22) | [`a01178d6`](https://github.com/meliodr/Reto-desarollo-web-/commit/a01178d6) |
| `feat/carga-excel-integrada` | [`7eb75244`](https://github.com/meliodr/Reto-desarollo-web-/commit/7eb75244) | [#23](https://github.com/meliodr/Reto-desarollo-web-/pull/23) | [`c5068227`](https://github.com/meliodr/Reto-desarollo-web-/commit/c5068227) |
| `docs/entrega-equipo-15-diciembre` | [`68ce5fe4`](https://github.com/meliodr/Reto-desarollo-web-/commit/68ce5fe4) | [#24](https://github.com/meliodr/Reto-desarollo-web-/pull/24) | [`056e111c`](https://github.com/meliodr/Reto-desarollo-web-/commit/056e111c) |
| `codex/rf058-navegacion-ejecucion` | [`f5843a44`](https://github.com/meliodr/Reto-desarollo-web-/commit/f5843a44) | [#25](https://github.com/meliodr/Reto-desarollo-web-/pull/25) | [`5e790ea3`](https://github.com/meliodr/Reto-desarollo-web-/commit/5e790ea3) |
| `codex/experiencia-demo-auditoria` | [`a519575c`](https://github.com/meliodr/Reto-desarollo-web-/commit/a519575c) | [#26](https://github.com/meliodr/Reto-desarollo-web-/pull/26) | [`edc6fb7f`](https://github.com/meliodr/Reto-desarollo-web-/commit/edc6fb7f) |
| `codex/auditoria-rf001` | [`5d4ce041`](https://github.com/meliodr/Reto-desarollo-web-/commit/5d4ce041) | [#27](https://github.com/meliodr/Reto-desarollo-web-/pull/27) | [`968cb4a2`](https://github.com/meliodr/Reto-desarollo-web-/commit/968cb4a2) |
| `codex/auditoria-rf002` | [`bd60c6a3`](https://github.com/meliodr/Reto-desarollo-web-/commit/bd60c6a3) | [#28](https://github.com/meliodr/Reto-desarollo-web-/pull/28) | [`72258931`](https://github.com/meliodr/Reto-desarollo-web-/commit/72258931) |
| `codex/auditoria-rf003` | [`ff8376d3`](https://github.com/meliodr/Reto-desarollo-web-/commit/ff8376d3) | [#29](https://github.com/meliodr/Reto-desarollo-web-/pull/29) | [`4fdeb196`](https://github.com/meliodr/Reto-desarollo-web-/commit/4fdeb196) |
| `feat/poa-area-del-producto` | [`c05571df`](https://github.com/meliodr/Reto-desarollo-web-/commit/c05571df) | [#30](https://github.com/meliodr/Reto-desarollo-web-/pull/30) | [`35a57c4a`](https://github.com/meliodr/Reto-desarollo-web-/commit/35a57c4a) |
| `feat/poa-formulacion-multi-area` | [`0364da2c`](https://github.com/meliodr/Reto-desarollo-web-/commit/0364da2c) | [#31](https://github.com/meliodr/Reto-desarollo-web-/pull/31) | [`c1703095`](https://github.com/meliodr/Reto-desarollo-web-/commit/c1703095) |
| `feat/interfaz-base-sisplan` | [`9f33b6e5`](https://github.com/meliodr/Reto-desarollo-web-/commit/9f33b6e5) | [#32](https://github.com/meliodr/Reto-desarollo-web-/pull/32) | [`233f4362`](https://github.com/meliodr/Reto-desarollo-web-/commit/233f4362) |

## Comprobación justo antes de podar

1. Actualizar con `git fetch origin` y comprobar los PR abiertos. Conservar cualquier rama cuya punta haya cambiado desde esta tabla, que sirva de base a otro PR o que un compañero siga usando.
2. Para la primera tanda, confirmar con `git merge-base --is-ancestor origin/RAMA origin/main`. La salida 0 acredita la inclusión en el historial.
3. Para la segunda, consultar `gh pr view NUMERO --json state,headRefOid,mergeCommit`. Comprobar la coincidencia de la punta y comparar `git rev-parse "origin/RAMA^{tree}"` con `git rev-parse "COMMIT_INTEGRADO^{tree}"`. Verificar también la ascendencia del commit integrado.
4. El ensayo `git remote prune --dry-run origin` no encontró referencias locales huérfanas. Esa operación limpia referencias locales de ramas que ya desaparecieron del servidor. La retirada de ramas de GitHub es una decisión aparte.
