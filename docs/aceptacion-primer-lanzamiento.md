# Aceptación antes del primer lanzamiento

Lista operativa para una instalación nueva. Ejecutar en staging con números, contactos y archivos de prueba; no usar conversaciones reales para pruebas destructivas.

## Flujos y automatizaciones

- [ ] Seleccionar cada número y confirmar que sus reglas usan únicamente Flows publicados en la WABA asociada.
- [ ] Simular una palabra coincidente en primer mensaje, segundo mensaje, fuera de horario y con un Flow guiado activo.
- [ ] Confirmar el orden de prioridad mostrado por el simulador y que la vista previa no envía ni persiste mensajes.
- [ ] Probar solicitud de baja, mensaje de bienvenida repetido y regla coincidente con dos frases de distinta longitud.

## Adjuntos y ClamAV

- [ ] Confirmar daemon ClamAV privado, conectado y con firmas recientes; verificar `/health` y configuración del host/puerto.
- [ ] Subir/recibir un archivo de prueba limpio y confirmar que solo se sirve con estado `CLEAN`.
- [ ] Probar una muestra de detección EICAR en staging aislado y confirmar bloqueo; nunca usar malware real.
- [ ] Detener ClamAV temporalmente y comprobar que los adjuntos quedan en error/bloqueados, mientras texto y panel continúan operando.
- [ ] Restablecer ClamAV y confirmar que el reintento controlado analiza el archivo antes de servirlo.

## Respaldos y recuperación

- [ ] Crear un respaldo manual y validar su integridad y ubicación privada.
- [ ] Restaurar ese respaldo en una base y volumen desechables; comprobar conversaciones, contactos, medios y acceso de administrador.
- [ ] Registrar retención, responsable y evidencia de la prueba. No probar restauración destructiva sobre producción.
- [ ] Reiniciar el Call Service en staging durante una llamada de prueba: el audio no se reanuda; comprobar que el servicio solicita terminar en Meta y cierra el registro como fallido con una nota clara.
- [ ] Mantener una sola réplica del Call Service mientras la recuperación de sesiones dependa de reconciliación al iniciar.

## Campañas, números y operación

- [ ] Validar que contactos sin consentimiento vigente, dados de baja o pausados no se seleccionan ni reciben campañas.
- [ ] Confirmar filtros, métricas y archivos exportados después de cambiar de WABA/número.
- [ ] Probar roles de agente y administrador, acceso permitido por número y sesión en móvil/desktop.
- [ ] Validar webhooks, estado de Meta, política fuera de horario y un flujo entrante/saliente con números de prueba.

## Evidencia

Por cada punto bloqueante, registrar responsable, fecha, resultado, captura/log saneado y enlace al runbook. No incluir tokens, SDP, teléfonos reales, contenido de clientes ni archivos sensibles.
