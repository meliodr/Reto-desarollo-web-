# SISPLAN · Primer corte de F2 y F3

| Corte | Implementado | Pendiente para el cierre |
|---|---|---|
| F2.1 | Apertura anual autónoma y presupuesto de referencia opcional. Un POA sin actividades permite asignar su dependencia durante la formulación. | Cotejar el alcance de programación de la rúbrica. |
| F2.2 | Producto y actividad con meta física, unidad del catálogo, responsable activo del área y fechas dentro de la vigencia. | Captura mensual y cuatrimestral, tareas, indicador operativo, meta de producto y medio de verificación. |
| F2.3 y F2.4 | Envío, devolución, corrección, aprobación de área, consolidación, aprobación institucional y publicación. El historial guarda revisión, motivo y actor. El POA publicado queda de solo lectura. | Versiones sucesoras de una publicación, instantáneas consultables de la programación y entrega del estado de entrada de F4. |
| F3.1 y F3.2 | Períodos mensuales, trimestrales, semestrales y anuales. Registro en la versión publicada, evidencia HTTPS, validación u observación y consulta del resultado. Un intento observado queda visible cuando se presenta el reemplazo. | Servicio común de evidencias basado en el contrato F0, archivos, reemplazo con ID estable e idempotencia. Acuerdo y verificación de agregados entre períodos. |
| F3.3 y F3.4 | Consulta de mediciones por eje, año y versión publicada. | Evaluaciones agregadas, ajustes estratégicos, informes conciliados, cierre y lecciones aprendidas. |

## Conciliación inicial de la Matriz POA

Fuente `POA TI 2026 V2.xlsx`, hoja «Matriz POA», filas 12–22. SHA-256 `e70eaeed1c81c0db822877fdb539f9f111a56acfb543fb6f08cbb8b77f5c40d8`.

| Fila | Producto | Actividad en origen | Meta anual | Meses con valor |
|---|---|---|---:|---|
| 12 | Licencias Microsoft | Migrar tenant y habilitar licencias | 90 % | Feb–Ago |
| 13 | Infraestructura virtual | Instalar y configurar servidores | 8 unidades | Feb, Mar, Abr, Jun, Jul |
| 14 | Socialización de herramientas TIC | Vacía | 3 unidades | Abr–Jun |
| 15 | Soportes TIC | Vacía | 2 unidades | Mar, Jun |
| 16 | Implementación de aplicaciones | Vacía | 13 unidades | Feb–Oct |
| 17 | Interoperabilidad institucional | Vacía | 4 unidades | May–Ago |
| 18 | Automatización de servicios internos | Vacía | 6 unidades | Feb, Mar, May, Jun |
| 19 | Servicios mediante API | Vacía | 3 unidades | Ene, Mar, May |
| 20 | Seguridad y controles de acceso | Vacía | 2 unidades | Mar, Jun |
| 21 | Ampliación de red Wi-Fi | Vacía | 3 unidades | Mar, Jun, Sep |
| 22 | Capacidad técnica | Vacía | 2 unidades | Mar, Ago |

Las filas 19 y 20 comparten el rótulo «Producto 8» y corresponden a productos distintos. Las celdas vacías de actividad, presupuesto o mes se conservan como ausentes. Un presupuesto de cero requiere valor explícito. La meta porcentual de la fila 12 se expresa como 90 % en pantalla y se distingue de las cantidades en unidades. La suma de sus cortes de origen es 0,90 en la escala que usa el Excel. Los valores fraccionarios del seguimiento requieren la confirmación del método aplicable antes de proponer un agregado.

El cronograma de la hoja contiene cuatro trimestres. La programación cuatrimestral del SRS usa tres grupos de cuatro meses. Su conversión requiere los valores mensuales y una regla de agregación por unidad. La columna de encargado designa un cargo. La planificación en SISPLAN requiere elegir una cuenta activa de la dependencia. El primer recorrido pide una actividad por producto. Las filas sin actividad requieren completar esa programación con el área o acordar el tratamiento de una meta de producto autónoma.

## Reglas del primer corte de seguimiento

- La fecha selecciona un bloque del calendario de la frecuencia configurada. Los bloques inicial y final se recortan a la vigencia de la versión. El intento activo es único por indicador y bloque.
- El método del indicador calcula valor directo, diferencia con la línea base o variación relativa a la magnitud de la línea base. Para proporciones de valor directo con unidad porcentual se puede registrar el conteo de personas distintas y la población. Cuando la población es cero queda el motivo y el resultado vacío.
- El cumplimiento se compara con la meta según el sentido del indicador. El porcentaje avance/meta se presenta para un valor directo ascendente con meta positiva. Una meta cero conserva la comparación y la razón queda vacía.
- Analista de Planificación registra. Director de Planificación valida u observa, con separación entre autor y revisor. La evidencia es una URL HTTPS de la medición. PostgreSQL conserva la autoría y los cambios.
- El recorrido automatizado usa PostgreSQL, Keycloak y Chromium. Los scripts `tests/f2_f3_avance.py` y `tests/f2_f3_interfaz.py` se ejecutan desde `infra/ci/verificar-f0.sh` con el otro módulo deshabilitado.
