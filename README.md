# Comanda del bar

Aplicacion web instalable para compartir mesas, pedidos, carta y cocina entre varios telefonos, tablets y una computadora del bar.

## Uso recomendado en el bar

La computadora del bar funciona como servidor. La tablet de cocina y los telefonos de trabajo se conectan a esa computadora por la misma red WiFi.

Ventajas:

- No depende de Render ni de un hosting gratuito.
- No se duerme por inactividad.
- La informacion queda guardada en la computadora del bar.
- Puede funcionar aunque internet falle, siempre que el WiFi local siga activo.

## Encender la comanda

1. Prender la computadora del bar.
2. Abrir esta carpeta:

   ```text
   C:\Users\WINDOWS\Desktop\app-comanda-main
   ```

3. Hacer doble click en:

   ```text
   iniciar-comanda.bat
   ```

4. Dejar esa ventana abierta durante el turno.

En la computadora se puede abrir:

```text
http://localhost:8000
```

Desde telefonos o tablets conectados al mismo WiFi, abrir:

```text
http://IP-DE-LA-PC:8000
```

Ejemplo:

```text
http://192.168.100.8:8000
```

La IP puede cambiar segun la red. Para verla en Windows, abrir PowerShell o Simbolo del sistema y ejecutar:

```powershell
ipconfig
```

Buscar la linea `Direccion IPv4` del adaptador WiFi.

## Instalar en telefonos y tablet

Android:

1. Abrir la direccion de la comanda en Chrome.
2. Tocar los tres puntos.
3. Elegir `Instalar aplicacion` o `Agregar a pantalla principal`.

iPhone/iPad:

1. Abrir la direccion de la comanda en Safari.
2. Tocar compartir.
3. Elegir `Agregar a pantalla de inicio`.

## Uso diario

- La tablet de cocina queda en la seccion `Cocina`.
- Los mozos toman pedidos en `Mesas` y usan `Retiro` para ver los pedidos listos, marcarlos retirados, registrarlos en caja y liberar la mesa para limpieza.
- Cuando el mozo envia una comanda, cocina la ve automaticamente.
- La ventana `iniciar-comanda.bat` debe quedar abierta mientras se usa el sistema.

La primera vez que se abre la app en cada telefono o tablet, elegir el puesto del dispositivo:

- `Mozo`: permite ver mesas, cargar pedidos, enviar a cocina y cobrar.
- `Cocina`: muestra solamente la pantalla de cocina para marcar productos en preparacion, listos o demorados.

En la tablet de cocina, tocar `Activar sonido` para que suenen los avisos de pedidos demorados. Los pedidos con mas de 15 minutos aparecen en un aviso superior.

## Donde se guardan los datos

La base local se guarda en:

```text
instance\comanda.sqlite3
```

No borrar ese archivo. Ahi estan las mesas, pedidos, carta y cierres.

## Actualizar la carta

La app lee la carta desde `menu.xlsx`, en la hoja `carta-plantilla`. Para actualizarla, reemplazá ese archivo en GitHub por la versión nueva y desplegá esos cambios. En Render, esto puede ocurrir automáticamente si el servicio tiene activado el despliegue automático.

La hoja necesita las columnas `titulo_seccion`, `producto`, `descripcion` y `precio`, como el archivo de ejemplo. Las secciones crean las categorías de la app. Las filas con precio `-` quedan pausadas y se muestran como **Consultar** hasta que se cargue un precio. La app revisa el archivo cada 30 segundos y conserva la última carta válida si el Excel nuevo tiene un formato incorrecto.

No se necesita configurar Google Cloud ni compartir credenciales. Los cambios de precios en pedidos ya cargados no alteran el precio registrado en esos pedidos.

## Si Windows muestra una alerta de firewall

Permitir el acceso de Python en redes privadas. Si no se permite, la computadora puede abrir la app, pero los telefonos/tablets quizas no puedan entrar.

## Publicar gratis con Render

Render gratis sirve para probar o mostrar la app, pero no es recomendable para el uso real del bar si no queres perder informacion.

El plan gratuito puede dormir, reiniciarse o borrar archivos locales del servidor. Para comandas reales, usar la computadora del bar como servidor local o contratar un servicio con base persistente.
