# Segundo factor de demostración por correo local

Desde la raíz: `bash infra/keycloak/correo/probar.sh`. La prueba compila el proveedor con el JDK de la imagen de Keycloak, crea un realm efímero y abre Chromium en una red interna de Docker sin puertos publicados. Usa la imagen de pruebas indicada por `SISPLAN_RUNNER` o construye la local si falta. Se prueba recepción en Mailpit, autenticación con PKCE, espera entre envíos, vencimiento, bloqueo tras tres errores y TOTP para el auditor y para correo no verificado. No se imprimen claves ni códigos. Al salir se elimina el buzón de prueba.

## Mostrarlo manualmente en una copia local

Solo en una copia de desarrollo, con las variables privadas de F0, el puerto local 8080 disponible y la web habitual en 4200. Mantén el mismo nombre de proyecto Compose de esa copia. No usar la base compartida ni un realm de producción.

```sh
docker compose -f compose.yaml -f infra/keycloak/correo/demo.yaml --profile institucional up -d --build keycloak
# Una vez listo Keycloak, si la copia es nueva:
python3 infra/keycloak/f0.py usuarios
python3 infra/keycloak/f0.py correo-local
```

Inicia una sesión nueva como `f0-analista`. Consulta el mensaje en http://127.0.0.1:18025 y verifica el código. La dirección ficticia es de prueba; Mailpit no reenvía. Cualquier persona con acceso al buzón local podría leer esos códigos. Los otros usuarios conservan el autenticador habitual. Para volver al flujo TOTP ejecuta `python3 infra/keycloak/f0.py usuarios` con la configuración original de la copia antes de retirar el complemento. No se cambia la configuración del realm general por defecto.

El proveedor solo atiende una identidad fija y verificada del cliente sisplan-web. Mantiene un desafío en memoria en un único nodo, ligado a la sesión y pestaña; un envío nuevo invalida el anterior. Dura 180 segundos con espera de 30 entre correos. El ensayo automatizado usa 8 y 3 segundos. No está diseñado para clústeres ni correo externo. No hay credenciales SMTP de Gmail ni se ha probado entrega externa.
