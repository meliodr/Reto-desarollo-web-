# SISPLAN

Aplicación de planificación institucional con Angular, .NET, PostgreSQL y Keycloak.
Permite formular y publicar PEI, programar y ejecutar POA, revisar evidencias y
consultar resultados dentro del ámbito de cada institución y rol.

## Entrega al equipo

La base compartida es **`main`**. Los PR #18–#23 están fusionados y sus bloques
funcionales pasaron las verificaciones de API y Angular antes del merge.
El [punto de entrega](docs/HANDOFF.md) contiene la evidencia, los límites y los
pendientes; los compañeros pueden continuar sin reanudar el chat del agente.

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

El proyecto sigue en desarrollo. [GAPS.md](docs/GAPS.md) detalla lo implementado
y lo pendiente, incluidas varias áreas en un expediente anual POA, administración
institucional, recuperación de otros formularios y consultas históricas.
La [auditoría inicial](docs/AUDITORIA-SRS-V1.md) y la
[bitácora de aceptación](docs/ACEPTACION-SRS-V1.md) conservan su fecha de base.

Los documentos de [planificación anterior](docs/plan-sisplan/10-ADAPTACION-SRS-V2.md)
y del [portal del equipo](docs/PORTAL.md) se conservan como referencias históricas.
