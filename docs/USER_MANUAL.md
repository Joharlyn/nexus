# Nexus — Manual de usuario

**Versión funcional de referencia:** `147366c` · **Autor:** Joharlyn Steven González Zabala · ITLA, diciembre de 2026

## 1. Propósito y acceso

Nexus es una aplicación web para organizar APIs externas y automatizar secuencias de solicitudes. El registro crea una cuenta y un workspace propio con rol OWNER. No se requiere programar un script para conectar los nodos; sí es necesario conocer el contrato de los endpoints que se desea consumir. La interfaz conserva sus etiquetas originales en inglés. Este manual utiliza esas etiquetas.

Acceda a la dirección facilitada por el administrador. En desarrollo local es `http://localhost:3000`; la entrega Docker utiliza `https://localhost:3443`. La CA de esta última debe estar confiada explícitamente en un entorno de navegador autorizado; consulte DEPLOYMENT.md. No continúe si el certificado no puede verificarse. Se recomienda una pantalla de escritorio para el editor visual, aunque la navegación general se adapta a pantallas estrechas.

## 2. Registro y sesión

1. En Login, abra la opción de registro. Introduzca nombre, correo, nombre de workspace, contraseña y confirmación. Use una dirección única. La contraseña debe contener al menos ocho caracteres Unicode y no superar 72 bytes UTF-8; la confirmación debe coincidir.
2. Complete el registro y vuelva a Login. Inicie sesión con el correo y contraseña. La creación de cuenta no inicia sesión automáticamente.
3. La pantalla Dashboard muestra los recursos del workspace. Si todavía no existen ejecuciones, las tasas y duraciones no disponibles no deben interpretarse como fallos.
4. Para salir use Sign out en el menú de cuenta. Si la sesión expira (15 minutos), vuelva a autenticarse. No comparta cookies ni contraseñas. El alcance V1 no incluye verificación por correo, recuperación automática de contraseña ni invitaciones desde la interfaz.

## 3. Navegación

| Sección | Uso |
|---|---|
| Dashboard | Inventario, actividad y métricas por período |
| APIs | Registro, edición y administración de endpoints |
| Credentials | Crear, reemplazar o eliminar credenciales autorizadas |
| Workflows | Diseñar, validar, guardar y publicar grafos |
| Executions | Inspeccionar resultados, pasos y errores de ejecución |
| Settings | Editar el nombre de cuenta y, como OWNER, del workspace |

## 4. Registrar una API y probar un endpoint

Ejemplo de lectura sin efectos de escritura: DummyJSON, URL base `https://dummyjson.com`. Es un servicio externo de demostración; puede no estar disponible y no forma parte de Nexus.

1. Entre en APIs, pulse **+ Register API**, indique Name, Base URL y una descripción opcional. Pulse **Register API**. Abra la tarjeta de la API.
2. En el detalle introduzca un nombre (por ejemplo, Get Products), método GET y ruta `/products`; pulse **Add endpoint**. La ruta es relativa a la URL base, no una URL absoluta. Los métodos admitidos son GET, POST, PUT, PATCH y DELETE.
3. Pulse **Test endpoint**. Configure parámetros si los necesita: por ejemplo una fila query `limit` con valor `2`. Pulse **Send test**. Observe estado HTTP, duración y vista previa del cuerpo. HTTP 200 indica éxito del servicio externo, no que todo workflow futuro tenga éxito.
4. Los parámetros temporales no cambian la configuración guardada. Use la acción de guardar defaults para persistirlos y las acciones de reset/clear para recuperar o eliminar valores guardados. Los parámetros de ruta obligatorios (por ejemplo `/products/:id`) deben completarse antes de enviar.
5. Para modificar el registro, use **Edit API**, haga el cambio y pulse **Save changes**. Cancel descarta los cambios del diálogo. Cambiar el destino o eliminar una API requiere OWNER y puede afectar referencias existentes.

Las pruebas de endpoint no crean ejecuciones de workflow ni se reintentan automáticamente. Las operaciones no GET pueden tener consecuencias reales: confirme únicamente en un servicio de pruebas y con permiso. No escriba tokens en query, headers ordinarios, body o descripción.

## 5. Administrar credenciales

Solo OWNER puede gestionar y utilizar credenciales en solicitudes autenticadas. Registre previamente una API HTTPS.

1. Abra Credentials y pulse **+ Create credential**.
2. Indique **Name (not a secret)**, seleccione Registered API y Authentication type: API key, Bearer token o Basic Auth.
3. Complete los campos específicos del tipo. En Bearer, escriba el token sin el prefijo `Bearer`. En API key, utilice un nombre de cabecera admitido. Pulse **Create credential**.
4. Seleccione la credencial en el panel de test del endpoint o en el inspector de un nodo HTTP cuando corresponda a esa API y origen. No copie el secreto al workflow.
5. Para actualizarlo utilice la acción de reemplazo; no se puede recuperar ni mostrar el valor original. Eliminar una credencial puede impedir la ejecución de flujos publicados que la referencian. La revocación no deshace solicitudes ya enviadas.

Nexus cifra el secreto y devuelve metadatos; no asuma que un servicio externo es confiable simplemente por usar HTTPS. Use credenciales de mínimo privilegio. Los ejemplos de este manual no necesitan secretos reales.

## 6. Diseñar y ejecutar un workflow

### 6.1 Primer flujo sin servicios externos

1. Abra Workflows y pulse **+ Create workflow**. Escriba un nombre, pulse **Create workflow** y abra el recurso creado.
2. En la paleta del Workflow Studio agregue Start y End. Arrastre los nodos para separarlos. Conecte una salida de Start a una entrada de End. Start no admite entradas y End no admite salidas.
3. Pulse **Validate**, corrija cualquier mensaje y pulse **Save**. Después, **Publish saved version** y confirme la publicación del borrador guardado.
4. Compruebe que aparece **Published · read only**. Pulse **Run** y confirme la ejecución de esa versión. Se abrirá el detalle de la ejecución.
5. Espere a que el estado pase a COMPLETED. Debe haber dos pasos SUCCESS. Si no se completa, inspeccione el detalle y contacte al administrador antes de volver a ejecutar.

### 6.2 Flujo con HTTP

Repita el proceso con un nuevo workflow Start → HTTP Request → End. Seleccione HTTP Request para abrir el inspector, elija la API y Endpoint registrados en la sección 4 y complete los parámetros necesarios. Use una petición GET pública para la demostración. Puede configurar cabeceras permitidas, cuerpo JSON cuando el método lo permita y timeout. El botón Validate evalúa el grafo y sus opciones; no envía la solicitud externa. Guarde, publique y ejecute. Consulte la salida y código HTTP del paso correspondiente.

### 6.3 Datos entre nodos, condiciones y reintentos

- En el inspector HTTP, active la opción de valores dinámicos cuando corresponda. Utilice el asistente de referencias, seleccione un nodo anterior y el campo deseado, y copie la referencia. Ejemplo ilustrativo: `{{nodes.product.output.body.id}}`, donde `product` debe ser el ID real del nodo; utilice el valor generado por el editor. Solo se resuelven salidas de ancestros disponibles. Las referencias exactas en JSON conservan el tipo del dato.
- Agregue un nodo Condition cuando necesite decidir según dos operandos. Puede comparar valores literales JSON escalares o referencias exactas. Configure ambas ramas TRUE y FALSE, con destinos inmediatos distintos y camino hacia End. Una decisión FALSE no es un error; los pasos no seleccionados se registran como SKIPPED. No se admite lógica arbitraria ni ciclos.
- Los reintentos son opt-in para GET, con límite de intentos, espera fija o exponencial y límites de tiempo. No se habilitan para escrituras. No todos los errores son recuperables. Revise los registros de intentos antes de repetir manualmente una operación.

### 6.4 Versiones

Una versión publicada es de solo lectura. Para editarla, selecciónela en el historial y use **Create draft from this version**. Solo puede existir un borrador activo. Guarde y publique la nueva versión; el número de versión aumenta. La ejecución utiliza la versión publicada seleccionada y conserva su definición en una instantánea independiente. No elimine workflows con historial o publicaciones (el sistema los protege). Si otro cambio produce conflicto, recargue y revise antes de volver a guardar; no sobrescriba a ciegas.

## 7. Consultar ejecuciones y métricas

Entre en Executions y abra una ejecución. El estado general puede ser PENDING, RUNNING, COMPLETED o FAILED. Los pasos pueden estar PENDING, RUNNING, SUCCESS, FAILED o SKIPPED. Consulte método, URL, estado HTTP, entradas/salidas, error y duración cuando existan; los reintentos muestran el historial disponible. Los datos antiguos pueden carecer de intentos o tiempos; la ausencia no es cero. No confunda una ejecución anterior con la definición de un borrador editado después.

En Dashboard seleccione 7, 30 o 90 días mediante Analytics period (UTC). El período incluye el día UTC en curso. La tasa de éxito divide ejecuciones COMPLETED entre las terminales COMPLETED + FAILED; si no hay terminales, la tasa no está disponible. Las ejecuciones en proceso se muestran por separado. Una prueba aislada de endpoint no aumenta estas métricas. La aplicación consulta los registros persistidos; no promete actualizaciones push en tiempo real.

## 8. Settings y resolución de problemas

Desde el menú de cuenta abra Settings. Account permite cambiar el nombre personal; Workspace permite al OWNER cambiar el nombre del espacio. Guarde explícitamente los cambios. El botón X o Escape cierra Settings y vuelve a la ruta anterior segura. No cambia el correo, el rol ni el identificador del workspace.

| Situación | Acción recomendada |
|---|---|
| Login no válido o expirado | Verifique datos y vuelva a entrar; no repita intentos rápidamente |
| HTTP 429 | Espere; existe limitación de solicitudes |
| No aparece un recurso | Compruebe workspace y permiso; no intente acceder a otro workspace |
| Validación de workflow falla | Revise nodos, conexiones, referencias, credenciales y campos obligatorios |
| Publish deshabilitado | Guarde el borrador y corrija errores; seleccione el borrador activo |
| Conflicto 409 | Recargue el recurso y revise cambios antes de reintentar |
| Endpoint bloqueado | Revise que sea un destino público permitido, que HTTPS sea válido y no haya redirect |
| Ejecución FAILED | Revise el paso fallido; no reejecute a ciegas si pudo producir efectos externos |
| Ejecución permanece activa | Consulte al administrador; no borre Redis ni reinicie por su cuenta |
| Certificado no confiable | Pida la CA del entorno o certificado válido; no desactive TLS |

## 9. Alcance del manual

Este recorrido deriva del código y de las pruebas de la versión de referencia. Los seis escenarios Chromium y la prueba HTTPS local fueron validados por el desarrollador; las pruebas de usabilidad con usuarios independientes están pendientes. Para evaluación, utilice cuentas y datos sintéticos. No se incluyen capturas ficticias; las capturas de la interfaz final pueden anexarse después de comprobar que no contienen secretos, correos personales o datos ajenos al proyecto.
