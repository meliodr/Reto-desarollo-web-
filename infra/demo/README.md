# Demostración institucional 2026

No es una instalación desde cero. Se necesita PostgreSQL con el esquema hasta 0046, las instituciones, usuarios y membresías F0, Keycloak y la API apuntando a una **copia de demostración**. No ejecutar sobre una base de trabajo. El script no vacía tablas. Si ya hay un POA de Horizonte para 2026, usa otra copia. La transacción se cancela ante un conflicto; repetir la carga con el mismo PEI de demostración no lo duplica.

Desde la raíz, en Linux, para una copia migrada llamada `sisplan_demo_equipo` y con las matrices originales en Descargas:

```sh
set -o pipefail
python3 infra/demo/datos.py "$HOME/Downloads/Ejes y Objetivos DIGEMAPS.xlsx" "$HOME/Downloads/POA TI 2026 V2.xlsx" | docker compose exec -T -e PGOPTIONS='-c demo.emisor=http://127.0.0.1:8080/realms/sisplan' postgres psql -X -U sisplan -d sisplan_demo_equipo
```

Ajustar el contenedor, el nombre de la copia (`sisplan_demo_…`) y el emisor al ambiente. El emisor debe coincidir con la membresía F0. La demo local de referencia usa 18083. No subir archivos de acceso ni matrices al repositorio. Ejecutar `python3 infra/demo/acceso.py --help` para ver cuentas. Usar una terminal privada, con el archivo local de la demo o las variables F0 de la propia instalación.

Para entrar como analista, ejecuta `python3 infra/demo/acceso.py analista`. Usa `f0-analista` como usuario, sin el nombre del rol. Pulsa Enter en la terminal solo cuando Keycloak pida el segundo factor. Para generar otro sin mostrar la contraseña, ejecuta `python3 infra/demo/acceso.py analista --codigo`. No compartas capturas de la terminal.

## Qué se está mostrando

El PEI coteja las filas 4–23 del Excel con el catálogo DIGEMAPS. Se simulan metas porcentuales, mediciones, fechas, responsables, decisiones y evidencias, no resultados institucionales. El POA usa las mensualidades de las 11 filas; se mantienen ambas filas rotuladas Producto 8 con identificadores distintos. Donde falta la actividad se utiliza la descripción del producto. La asignación al área de Planificación es ilustrativa. No se han publicado datos en una institución real.

En Instituto Horizonte, abrir Tablero, año 2026, T3. PEI: proporción de mediciones validadas que cumplen. POA: proporción de actividades con meta positiva que alcanzan al menos 90 % con evidencias validadas. No se promedian unidades ni se sustituye un cierre oficial. Cambiar a T4 permite revisar la actividad pendiente; las fechas próximas y movimientos cubren el año seleccionado, no solo el trimestre.
