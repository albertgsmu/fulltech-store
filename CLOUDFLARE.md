# Fulltech Store en Cloudflare

La tienda usa Workers para el servidor, D1 para guardar el catálogo y las claves/sesiones administrativas, y un bucket R2 privado para las fotos que se carguen desde el panel.

## Preparación de la cuenta

1. Instala las dependencias desde la carpeta del proyecto con `npm install`.
2. Inicia sesión en Cloudflare con `npx wrangler login`.
3. Crea la base con `npx wrangler d1 create fulltech-store`. Copia el `database_id` que muestre Wrangler y reemplaza `REEMPLAZAR_CON_ID_DE_D1` en `wrangler.jsonc`.
4. Crea el bucket con `npx wrangler r2 bucket create fulltech-store-media`. Cloudflare puede pedir activar la suscripción de uso de R2; revisa la pantalla de facturación antes de aceptarla.
5. Aplica el esquema: `npm run db:remote`.
6. Prepara y publica: `npm run deploy:cloudflare`.
7. Crea el secreto temporal de configuración con `npx wrangler secret put ADMIN_SETUP_TOKEN`. Usa una cadena aleatoria larga, guárdala para el primer acceso y no la subas a GitHub.
8. Abre `/admin`, pega el token temporal y crea una clave administrativa de al menos 14 caracteres. Cuando confirmes que puedes entrar, elimina el secreto temporal con `npx wrangler secret delete ADMIN_SETUP_TOKEN`.

El panel sigue oculto tras cinco pulsaciones sobre el logo. Además, cada operación administrativa valida una sesión segura en el servidor. El token temporal solo permite crear la primera clave y deja de ser aceptado una vez que ya existe una credencial.

## Conectar el despliegue a GitHub

En Cloudflare, abre **Workers & Pages**, selecciona `fulltech-store` y conecta el repositorio público `albertgsmu/fulltech-store` desde **Settings → Builds**. Configura el comando de compilación como `npm run build:cloudflare` y el comando de despliegue como `npx wrangler deploy`. La publicación requiere que el `database_id` real esté guardado en `wrangler.jsonc` y que el bucket R2 exista.

## Desarrollo local

Después de crear los recursos, ejecuta `npm run db:local` para preparar el D1 local y `npm run dev:cloudflare` para abrir la tienda en el servidor local de Wrangler. El acceso local inicial también requiere configurar `ADMIN_SETUP_TOKEN` en un archivo `.dev.vars` ignorado por Git.
