# Análisis de seguridad de archivos

Margarita usa ClamAV para analizar adjuntos antes de servirlos en una conversación o enviarlos a Meta. El análisis se realiza dentro de la infraestructura del negocio; el contenido de los chats no se envía a un escáner público.

## Infraestructura

- Despliega un daemon ClamAV que acepte el protocolo `INSTREAM` en una red privada accesible desde el servicio Margarita.
- No expongas el puerto TCP 3310 a Internet ni a redes de clientes.
- Mantén actualizadas las firmas de malware en el servicio ClamAV.
- Configura en Margarita:

```dotenv
CLAMAV_HOST=<host privado del servicio>
CLAMAV_PORT=3310
CLAMAV_TIMEOUT_MS=20000
MEDIA_MAX_BYTES=26214400
```

El límite `MEDIA_MAX_BYTES` debe ser igual o menor que el máximo de flujo configurado en ClamAV. Si se cambia, revisa también los límites de descarga de Meta y de los uploads.

## Flujo

1. El webhook guarda el mensaje y su adjunto queda `PENDING`; el webhook no espera al escáner.
2. Al descargarse el archivo desde Meta o al subirse desde el panel, los bytes pasan por ClamAV antes de guardarse como disponibles o enviarse.
3. Un resultado limpio marca el archivo `CLEAN` y guarda su SHA-256 para identificar la versión analizada.
4. Una detección lo marca `BLOCKED`, elimina la copia local/R2 y conserva el mensaje sin exponer el contenido.
5. Si falta el host, ClamAV no responde o supera el tiempo límite, queda `ERROR`; el panel permite reintentar. Los estados distintos de `CLEAN` nunca se sirven.

El endpoint de medios conserva autorización por sesión, workspace, rol y conversación. Los archivos limpios usan `X-Content-Type-Options: nosniff`; formatos que no están permitidos para vista en línea se entregan como descarga.

Este gate cubre archivos multimedia recibidos por WhatsApp y multimedia adjuntada a mensajes desde el panel. Las importaciones CSV/XLSX de campañas tienen otro flujo y todavía no pasan por este escáner.

## Puesta en marcha y validación operativa

Antes de habilitar adjuntos en producción:

- verifica desde la red privada que Margarita alcanza el daemon;
- confirma que las firmas se actualizan y que el límite INSTREAM supera `MEDIA_MAX_BYTES`;
- comprueba un archivo normal de cada tipo utilizado (imagen, audio, video y documento);
- comprueba el bloqueo con el archivo de prueba EICAR en un entorno desechable, nunca en una conversación real;
- detén temporalmente el daemon en staging y confirma que el archivo queda sin servir, pero el mensaje de texto y webhook continúan;
- revisa logs solo por ID de mensaje, tipo y estado; no registres contenido ni tokens.

ClamAV reduce el riesgo, pero no garantiza detectar todo malware. El antivirus no sustituye actualización de navegador/ sistema operativo, límites de tamaño, autorización ni precaución al abrir documentos.

