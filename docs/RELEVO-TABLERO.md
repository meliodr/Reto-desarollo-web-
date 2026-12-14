# Tablero de SISPLAN · entrega al equipo

El diseño actual es una base de trabajo, no la propuesta final. El equipo se encargará del rediseño. La referencia visual es [Remedy, pantalla 1](https://selectedscreens.com/s/nizam-remedy-compliance-dashboard/#screen-1), adaptada a modo claro. El contrato funcional es `SRS-v1.0.pdf`.

## Lo primero que debe poder decidir cada persona

- ¿Qué vence antes? Mostrar días restantes, actividad, responsable y acceso al expediente. Distinguir el plazo de entrega del fin de una actividad.
- ¿Qué me toca resolver? Separar tareas asignadas de pendientes institucionales. No ofrecer acciones fuera del rol (RF-050/051).
- ¿Qué se desvió? Contrastar meta, declarado y verificado por período sin mezclar unidades ni confundir ausencia de datos con cero (RF-047/058). No inventar pronósticos.

Reducir textos explicativos y espacios vacíos. Reservar el color para prioridades y estados con etiquetas legibles. Probar escritorio y móvil, teclado, contraste y cambio de institución. Verificar que cada acceso abra el expediente correcto.

## Punto de partida

- Pantalla: `frontend/src/app/institution-home.{ts,html,css}`. Navegación y estilos: `frontend/src/app/app.{html,css}` y `frontend/src/styles.css`.
- Cálculos y pruebas: `frontend/src/app/avance-tablero.ts` y `avance-tablero.spec.ts`. Las cifras actuales son proporciones de mediciones y actividades, no un índice global de cumplimiento.
- Demo opcional: `infra/demo/README.md`. Requiere una copia local de la base, cuentas F0 y las matrices originales. Git no comparte sesiones, contraseñas ni registros locales.
- Control: desde `frontend`, ejecutar `npm ci`, `npm test -- --watch=false` y `npm run build`. Entregar el cambio en un PR con capturas de escritorio y móvil sin datos de acceso.
