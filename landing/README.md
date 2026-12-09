# Landing (sitio estático)

Esta carpeta es la **página de venta** del producto, separada de la aplicación
para publicarla en su propio dominio (Cloudflare Pages o cualquier hosting
estático).

## Cómo se edita

Las fuentes son las plantillas `.ejs` de esta misma carpeta:

- `index.ejs` → `index.html`
- `novedades.ejs` → `novedades.html`
- `ia.ejs` → `ia.html`
- `precios.ejs` → `precios.html`
- `demo.ejs` → `demo.html`
- `onboarding.ejs` → `onboarding.html`
- `configuracion-por-negocio.ejs` → `configuracion-por-negocio.html` (guía pública breve; el checklist operativo completo se conserva en `docs/configuracion-por-negocio.md`)
- `guia.ejs` → `guia.html`
- `plantillas.ejs` → `plantillas.html`
- `privacidad.ejs` → `privacidad.html`
- `acceso.ejs` → `acceso.html`

Los parciales `_head.ejs`, `_header.ejs` y `_footer.ejs` se incluyen desde
cada página. El CSS vive en `assets/css/` (`tokens.css` y `site.css`) y las
imágenes en `assets/img/`.

```bash
npm run landing:build
```

El comando renderiza las plantillas a HTML en esta misma carpeta, copia los
assets de marca y los favicons, y **no borra** las plantillas, `assets/` ni el
`README.md`. Los `.html` son generados: no se editan a mano.

Los precios y alcances por plan viven en `src/content/pricing.ts`; la fuente
comercial que gobierna es `docs/precios.md`. La guía pública explica el alta
sin exponer el checklist técnico interno; el equipo usa
`docs/configuracion-por-negocio.md` para validar cada operación.
El resumen de producto de la portada y la página `/novedades` se mantiene en
`src/content/releases.ts`; no cambies los HTML generados a mano. Confirma que
las funciones anunciadas estén implementadas en `main` y aclara cualquier
dependencia de Meta o servicios externos.

## Demo

La página `/demo` es un simulador estático que llama a la API de demo de la
aplicación:

- `DEMO_API_BASE` (build): base de la app que expone `/api/demo/session` y
  `/api/demo/chat`. Por defecto `https://demo.margaritaapp.org`.
- `DEMO_URL` (build): enlace directo a la demo. Por defecto
  `${DEMO_API_BASE}/demo`.

Si la app no está publicada en esa base, la página muestra un aviso con el
enlace directo. Para que el simulador funcione de punta a punta, la app debe
tener `DEMO_ENABLED=true` y permitir el origen del sitio (mismo dominio o CORS).

## Cómo subirlo

**Cloudflare Pages**

1. Crea un proyecto conectado al repositorio.
2. Build command: vacío (o `npm run landing:build` si prefieres generarlo en CI).
3. Output directory: `landing`.
4. Publica.

O por CLI, después de `npm run landing:build`:

```bash
npx wrangler pages deploy landing --project-name margarita
```

**Railway**: un servicio aparte con la raíz en `landing` y un servidor
estático; no necesita variables ni base de datos.

No hay `_headers`, `_redirects`, `wrangler.toml` ni `functions/`: el sitio es
HTML/CSS/JS plano. Cloudflare Pages resuelve las URLs limpias (`/ia` →
`ia.html`) automáticamente.

## Dominios

| Dirección | Qué sirve |
| --- | --- |
| `margaritaapp.org` | Este sitio (oferta, guías, privacidad) |
| `app.margaritaapp.org` | Portal compartido del panel; cada usuario entra al espacio de su negocio |

El botón «Iniciar sesión» lleva a `acceso.html`, que enlaza al portal único
`https://app.margaritaapp.org/auth/login`. El alta pública todavía no está habilitada;
por ahora el equipo provisiona el workspace y la cuenta administradora.


## Pixel de Meta y WhatsApp

Variables de **build** (Cloudflare Pages → Environment variables):

- `META_PIXEL_ID`: ID del pixel. Si está vacío, no se renderiza el pixel.
- `SUPPORT_WHATSAPP`: número con lada, solo dígitos (`5215564870481`).
- `SUPPORT_WHATSAPP_DISPLAY`: cómo se muestra (`+52 1 55 6487 0481`).
- `SUPPORT_WHATSAPP_TEXT`: mensaje precargado al abrir WhatsApp.

Eventos que dispara el pixel:

- `PageView` en todas las páginas.
- `ViewContent` en `/precios` y `/demo`.
- `Contact` al hacer clic en cualquier enlace `wa.me`.

Para activarlo: pon el ID en Cloudflare Pages y vuelve a desplegar; o construye
con `META_PIXEL_ID=... npm run landing:build` y sube el resultado.
