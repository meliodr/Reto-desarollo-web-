# SISPLAN

Aplicación de planificación institucional con Angular, .NET, PostgreSQL y Keycloak.
Permite formular y publicar PEI, programar y ejecutar POA, revisar evidencias y
consultar resultados dentro del ámbito de cada institución y rol.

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
