# Activar Google Sheets y Apps Script

El sorteo elegido ya está en tu hoja. Estos pasos conectan la página pública con esa hoja sin cambiar las asignaciones.

## Abrir el proyecto

1. Abre la hoja con la **cuenta propietaria**.
2. Entra a **Extensiones → Apps Script**.
3. Ponle al proyecto el nombre **The Giving Circle**.

Si Google muestra un error al abrir Apps Script y tienes varias cuentas abiertas, usa una ventana privada e inicia sesión solo con la cuenta propietaria. No hace falta cambiar los permisos de la hoja: debe seguir restringida.

## Copiar los archivos

En el editor de Apps Script:

1. Sustituye todo el contenido del archivo de código inicial por [Code.gs](../apps-script/Code.gs). El nombre del archivo de código puede ser `Code` o `Código`.
2. Pulsa **+ → HTML**, escribe `Admin` como nombre y pega [Admin.html](../apps-script/Admin.html).
3. En **Configuración del proyecto**, activa **Mostrar el archivo de manifiesto appsscript.json en el editor**.
4. Abre ese archivo y reemplázalo por [appsscript.json](../apps-script/appsscript.json).
5. Guarda todos los cambios.

En GitHub puedes abrir cada archivo y pulsar **Raw** para copiar su contenido completo, sin números de línea.

## Autorizar y activar

1. En la lista de funciones del editor, selecciona `configureProject` y pulsa **Ejecutar**.
2. Autoriza el proyecto con la cuenta propietaria. Necesita acceso a las hojas de cálculo, a tu identidad para verificar la administración y al panel lateral de Sheets.
3. Comprueba que la ejecución termine sin errores. Este paso registra la hoja, la cuenta administradora y la firma del sorteo existente. No vuelve a sortear.
4. Pulsa **Implementar → Nueva implementación → Aplicación web**.
5. Configura **Ejecutar como: Yo** y **Quién tiene acceso: Cualquier persona**.
6. Pulsa **Implementar** y copia la URL que termina en **`/exec`**.

Solo la aplicación web queda accesible para consultar resultados. La hoja completa debe conservar **Acceso general: Restringido**.

Comparte la URL `/exec` en el chat para terminar la conexión con GitHub Pages y hacer la prueba desde un celular. Todavía no envíes el enlace a la familia.

## Usar los dos botones

Recarga la hoja y abre **Intercambio → Administrar intercambio**.

- **Agregar participante:** escribe su nombre y familia. Queda pendiente para el siguiente sorteo y los resultados activos siguen iguales.
- **Resortear:** confirma que quieres un reparto nuevo. Incluye toda la lista, conserva las restricciones, guarda una pestaña de respaldo y reinicia el registro de consultas.

No es necesario pulsar **Resortear** para activar el sitio: el tercer mix ya está elegido. Hazlo únicamente cuando quieras cambiar los resultados.
