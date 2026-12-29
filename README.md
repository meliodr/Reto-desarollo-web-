# SISPLAN

## Demo local con correo (Linux)

Desde la raíz de este repositorio, con Docker Compose 2.24.4 o superior, Python 3, Node 24, npm, curl y OpenSSL.

```sh
bash sisplan.sh iniciar
```

El arranque aplica las migraciones pendientes antes de levantar la API. Si cambió
`frontend/package-lock.json` desde la última instalación, ejecuta `npm ci --prefix frontend`
antes de iniciar la demo.

Deja esa terminal abierta hasta que Angular indique `Local: http://127.0.0.1:4200/`. Es normal esperar mientras se preparan Keycloak y .NET 10. Si interrumpes el arranque, repite el comando. En otra terminal, desde la misma carpeta:

```sh
bash sisplan.sh cuenta analista
```

Usa la contraseña en privado. El segundo factor del analista llega al buzón de prueba http://127.0.0.1:18025 (no se reenvía a Internet). Para `admin`, `super`, `responsable`, `director-area`, `director-plan`, `autoridad` y `auditor`, sustituye `analista` por la cuenta y pulsa Enter cuando se solicite el código. No compartas la terminal ni el buzón.

- Opcional antes de crear planes: `bash sisplan.sh datos` importa las matrices de `~/Downloads` descritas en [la guía de datos](infra/demo/README.md). No usar si ya creaste un POA de 2026.
- Diagnóstico: `bash sisplan.sh logs`. Para detener: Ctrl+C en Angular, después `bash sisplan.sh parar`. Los volúmenes se conservan.
- La demo usa el proyecto Compose `sisplan-prueba-flujos`, con Keycloak en 18083, PostgreSQL en 55432 y API en 5080. Las claves locales se guardan en `~/.local/state/sisplan-prueba-flujos/env`, fuera del repositorio. Usa solo datos ficticios.


Aplicación de planificación institucional con Angular, .NET, PostgreSQL y Keycloak.
Permite formular y publicar PEI, programar y ejecutar POA, revisar evidencias y
consultar resultados dentro del ámbito de cada institución y rol.

## Aceptación en un entorno de ensayo

Para la prueba integral con las matrices originales usa Linux, Docker Compose y
los requisitos de la demo. Define las rutas locales antes de iniciar la prueba.
El script crea un proyecto Compose temporal. Mantén ambos libros fuera del repositorio.

```sh
export SISPLAN_MATRIZ_POA="$HOME/Downloads/POA TI 2026 V2.xlsx"
export SISPLAN_MATRIZ_PEI="$HOME/Downloads/Ejes y Objetivos DIGEMAPS.xlsx"
bash infra/ci/aceptacion-srs.sh
```

Si las descargas incluyen un sufijo como `(1)`, ajusta las rutas. Para la sesión
con el equipo usa el [guion de la demo](docs/RECORRIDO-UI.md) y la
[lista de comprobación de RF-029](docs/auditoria/RF-029-RETIRADAS.md).

## Entrega al equipo

La base compartida es **`main`**. La [matriz funcional](docs/GAPS.md) reúne la evidencia de los 62 requisitos de SRS v1.0. El [punto de entrega](docs/HANDOFF.md) resume las pruebas y sus límites. El ejemplo supone que `origin` apunta al repositorio del equipo.

```sh
git switch main
git pull --ff-only origin main
git switch -c feat/nombre-del-requisito
```

El contrato vigente es **SRS v1.0**. El presupuesto se muestra como «Por definir»;
no se admiten montos ni exportación de planes o informes. La documentación
histórica de v2 no modifica ese alcance.

## Arranque y verificación

- [Guía del equipo y aceptación](docs/EQUIPO-SRS-V1.md).
- [API, PostgreSQL, Keycloak y cuentas de demostración](backend/README.md#arranque-local-de-f0).
- [Angular y pruebas de interfaz](frontend/README.md#ejecución-local).
- [Contrato OpenAPI](contracts/pei.openapi.yaml).
- [Workflow de verificación con servicios reales](.github/workflows/f0.yml).

Las credenciales se configuran en cada entorno y se conservan fuera del
repositorio. Los recorridos de aceptación usan bases desechables; revisen su guía
antes de ejecutarlos sobre datos propios.

## Alcance y pendientes

La cobertura incluye varias áreas en un POA, administración institucional, recuperación de propuestas, informes históricos y revisión de Excel. La [guía de verificación](docs/EQUIPO-SRS-V1.md#verificación) distingue las pruebas con los libros originales de las ejecutadas en GitHub Actions.
La [auditoría inicial](docs/AUDITORIA-SRS-V1.md) y la
[bitácora de aceptación](docs/ACEPTACION-SRS-V1.md) conservan su fecha de base.

Los documentos de [planificación anterior](docs/plan-sisplan/10-ADAPTACION-SRS-V2.md)
y del [portal del equipo](docs/PORTAL.md) se conservan como referencias históricas.