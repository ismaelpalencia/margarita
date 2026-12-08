# Operación interna de clientes con Margarita Ops

**Documento interno.** No enviar al cliente: contiene el procedimiento de operación y control comercial.

## Modelo de operación

Cada cliente vive en una instalación independiente de Margarita: un proyecto Railway, un PostgreSQL, variables, dominio, almacenamiento y credenciales Meta propios. No reutilices la base ni los secretos de Palencia. La herramienta Margarita Ops escrita en Go registra pagos confirmados y administra la vigencia del plan; no concede al cliente acceso a Railway ni al token interno.

Palencia se administra como cliente **Pro** normal. Sus permisos técnicos para desarrollar se mantienen fuera del producto; en el panel ve su plan, vigencia y consumo como cualquier administrador cliente.

## Preparación local del operador

Requisitos: Go 1.22 o superior y Railway CLI autenticada en la cuenta operadora. Desde la raíz del repositorio:

```bash
npm run ops:build
export MARGARITA_OPS_URL="https://dominio-de-la-instalacion"
export MARGARITA_OPS_TOKEN="secreto-aleatorio-de-al-menos-32-caracteres"
```

Genera un secreto nuevo para `OPS_API_TOKEN` en **cada** instalación, guárdalo solo en el gestor de secretos y en las variables privadas de Railway. No uses el valor de `CALLS_INTERNAL_SECRET`. No escribas el token en tickets, documentación, historial compartido de terminal ni chats.

El binario queda en `dist/margarita-ops` (macOS/Linux). Puedes compilarlo para otras plataformas con `GOOS`/`GOARCH` de Go. La herramienta no requiere dependencias Go externas.

## Alta de una instalación

1. Confirma transferencia, razón social, persona responsable, plan, período, importe y referencia bancaria. La referencia debe ser única por cliente.
2. Revisa la vista previa de Railway:

   ```bash
   ./dist/margarita-ops provision --name "Margarita Cliente" --railway-workspace "workspace-operador" --repo "organizacion/margarita" --branch main
   ```

   `provision` solo imprime los comandos sugeridos: no crea recursos ni despliega. Revísalos y opera en Railway de forma manual. Crea proyecto separado, PostgreSQL, servicio web y dominio; no conectes el repositorio de otro cliente ni uses el `.env` de Palencia.
3. Configura variables desde `.env.example` y la guía [`configuracion-por-negocio.md`](configuracion-por-negocio.md). Genera secretos diferentes por cliente; conecta el URL de PostgreSQL de Railway; completa Meta, almacenamiento y respaldos.
4. Revisa `/health`, webhook, login, WhatsApp y respaldo. Completa los bloqueantes del checklist y guarda la evidencia sin secretos.
5. Configura `OPS_API_TOKEN` y comprueba la instalación con `status`.
6. Después de verificar el pago, activa el plan desde la CLI. Los topes de IA y minutos deben corresponder al acuerdo; el programa exige que se indiquen explícitamente.

## Operación de planes y pagos

```bash
./dist/margarita-ops status --slug palencia
./dist/margarita-ops activate --slug palencia --plan PRO --months 1 --amount-mxn 4900 --reference TRANSFER-2026-001 --operator "Nombre operador" --ai-replies 2000 --call-minutes 500
./dist/margarita-ops grace --slug cliente --days 7
./dist/margarita-ops suspend --slug cliente
```

Los comandos requieren `--url`/`MARGARITA_OPS_URL` y `MARGARITA_OPS_TOKEN`. `activate` guarda el registro de pago y actualiza la vigencia en una transacción. Si se repite la referencia del mismo cliente, la API lo rechaza sin duplicar el pago. Antes de activar, coteja importe y referencia contra el comprobante; la CLI no consulta bancos ni verifica transferencias.

`status` muestra la ficha comercial y los últimos pagos. La pantalla **Panel → Estado del sistema → Resumen** muestra al negocio únicamente plan, vigencia y uso; no permite editar plan ni pagos.

## Planes, límites y cuidado de la operación

Los nombres, precios y funciones aprobadas están en [`precios.md`](precios.md). El registro guarda límites configurados por instalación y capacidades del plan: usuarios, números, respuestas de IA, minutos, campañas y reportes avanzados. El conteo de respuestas automáticas de IA ya se detiene al llegar al límite almacenado. El consumo de llamadas se registra en historial, pero el tope de minutos aún requiere una guardia de uso por duración antes de considerarlo enforcement completo; no vendas la bolsa como límite técnico automático hasta cerrar esa pieza.

El servidor limita altas de usuarios y números, campañas y llamadas por plan, además de las respuestas automáticas de IA. El máximo técnico de Pro se configura actualmente en cinco números, además del rango comercial descrito como “varios”. Reportes avanzados y bolsa de minutos aún no tienen enforcement completo. Una instalación con vigencia vencida mantiene acceso a la bandeja, pero las acciones con entitlement quedan bloqueadas; la suspensión global se aplica mediante la CLI. Mantén la activación bajo revisión manual y ofrece solo lo habilitado y verificado. Antes de suspender, confirma el tratamiento contractual de acceso y exportación de datos.

No guardes comprobantes bancarios, CLABE, tarjetas, tokens Meta, claves de IA ni secretos Railway en la nota comercial. Registra solo referencia, importe, fecha, operador y evidencia en el sistema contable aprobado.

## Seguridad y recuperación

- Limita `OPS_API_TOKEN` a la herramienta local del operador; mínimo 32 caracteres aleatorios y distinto por instalación.
- Rota el token en Railway y el archivo local de entorno si hay exposición o cambio de operador.
- No dejes el token en un equipo compartido. Restringe permisos del archivo de variables.
- Las rutas `/internal/ops/*` no usan la sesión del panel: autentican exclusivamente con el secreto interno y comparan en tiempo constante.
- El comando `provision` es vista previa únicamente y nunca ejecuta Railway ni un despliegue.
- Para revertir un error de pago, no edites SQL directamente: corrige la vigencia mediante un nuevo procedimiento auditado y conserva la referencia original. Si hay duda, suspende nuevas activaciones y corrige con el operador responsable.

## Fuera del alcance actual

No hay cobro automático, integración bancaria, portal de pago, multi-tenant, SSO central, aprovisionamiento Railway automático, renovación automática, facturación ni notificación de vencimiento. No se usa una instalación para alojar varios clientes. La fecha vencida no suspende automáticamente todo el workspace.
