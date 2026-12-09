import seed from "./seed.generated.js";

const encoder = new TextEncoder();
const productImagePattern = /^productos\/(?:minorista|mayorista)-\d{2}-[1-4](?:-detalle)?\.jpg$/;
const mediaImagePattern = /^media\/([a-f0-9]{32}\.(?:jpg|png|webp))$/;
const adminCookie = "fulltech_admin";
const sessionLifetime = 8 * 60 * 60 * 1000;

class StoreError extends Error {}

function json(value, status = 200, extra = {}) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra }
  });
}

function randomHex(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

function equalText(left, right) {
  const a = encoder.encode(String(left ?? ""));
  const b = encoder.encode(String(right ?? ""));
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] || 0) ^ (b[i] || 0);
  return difference === 0;
}

function initialState() {
  return {
    categories: [...new Set(seed.tienda.productos.map(product => product.categoria))],
    products: seed.tienda.productos.map(product => ({
      ...product,
      detail: seed.detallesProducto[product.id] || { resumen: product.nombre, datos: [] },
      visible: true,
      colors: []
    }))
  };
}

async function readState(env) {
  let row = await env.DB.prepare("SELECT state_json FROM fulltech_state WHERE id = 1").first();
  if (!row) {
    await env.DB.prepare("INSERT OR IGNORE INTO fulltech_state (id, state_json) VALUES (1, ?)")
      .bind(JSON.stringify(initialState())).run();
    row = await env.DB.prepare("SELECT state_json FROM fulltech_state WHERE id = 1").first();
  }
  if (!row?.state_json) throw new Error("La base de datos no contiene el catálogo.");
  return JSON.parse(row.state_json);
}

async function writeState(env, state) {
  const serialized = JSON.stringify(state);
  if (encoder.encode(serialized).byteLength > 1_900_000) throw new StoreError("El catálogo ha alcanzado el tamaño permitido.");
  await env.DB.prepare("INSERT INTO fulltech_state (id, state_json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json")
    .bind(serialized).run();
}

function visibleProducts(state) {
  return state.products
    .filter(product => product.visible && (!product.colors.length || product.colors.some(color => color.visible)))
    .map(({ visible, colors, ...product }) => ({ ...product, colors: colors.filter(color => color.visible) }));
}

async function catalogScript(env) {
  const state = await readState(env);
  const products = visibleProducts(state);
  const details = Object.fromEntries(products.map(product => [product.id, product.detail]));
  const publicProducts = products.map(({ detail, ...product }) => product);
  const store = { whatsapp: seed.tienda.whatsapp, productos: publicProducts, categorias: state.categories, administracion: true };
  return "const tienda = " + JSON.stringify(store).replace(/</g, "\\u003c")
    + ";\nconst detallesProducto = " + JSON.stringify(details).replace(/</g, "\\u003c") + ";";
}

async function requestJson(request, maxBytes = 300_000) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new StoreError("La solicitud supera el tamaño permitido.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new StoreError("La solicitud supera el tamaño permitido.");
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new StoreError("Los datos enviados no son válidos."); }
}

function text(value, max, required = true) {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) {
    throw new StoreError("Revisa los campos obligatorios y su longitud.");
  }
  return value.trim();
}

function imageUrl(value, optional = false) {
  if (!value && optional) return "";
  if (typeof value !== "string" || (!productImagePattern.test(value) && !mediaImagePattern.test(value))) {
    throw new StoreError("Selecciona una foto válida.");
  }
  return value;
}

function amount(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 999999999) throw new StoreError("Ingresa un precio válido en pesos.");
  return value;
}

function saveProduct(state, input) {
  if (!input || typeof input !== "object" || !input.detail || typeof input.detail !== "object") {
    throw new StoreError("Revisa los datos del producto.");
  }
  const old = state.products.find(product => product.id === input.id);
  if (input.id && !old) throw new StoreError("El producto ya no existe.");
  if (!state.categories.includes(input.categoria)) throw new StoreError("Selecciona una categoría.");
  if (!Array.isArray(input.colors) || input.colors.length > 24 || !Array.isArray(input.detail.datos) || input.detail.datos.length > 30) {
    throw new StoreError("Revisa los detalles y colores.");
  }
  const colors = input.colors.map(color => ({
    id: old?.colors.some(previous => previous.id === color.id) ? color.id : randomHex(8),
    nombre: text(color.nombre, 45),
    imagen: imageUrl(color.imagen, true),
    visible: color.visible === true
  }));
  if (new Set(colors.map(color => color.nombre.toLowerCase())).size !== colors.length || new Set(colors.map(color => color.id)).size !== colors.length) {
    throw new StoreError("Cada color debe ser único.");
  }
  const product = {
    id: old?.id || crypto.randomUUID(),
    nombre: text(input.nombre, 140),
    categoria: input.categoria,
    precio: amount(input.precio),
    ...(input.precioLive ? { precioLive: amount(input.precioLive) } : {}),
    imagen: imageUrl(input.imagen),
    fotoAdicional: imageUrl(input.fotoAdicional, true),
    descripcion: text(input.descripcion || "", 500, false),
    mayorista: input.mayorista === true,
    visible: input.visible === true,
    colors,
    detail: {
      resumen: text(input.detail.resumen, 1000),
      datos: input.detail.datos.map(pair => {
        if (!Array.isArray(pair) || pair.length !== 2) throw new StoreError("Revisa las especificaciones del producto.");
        return [text(pair[0], 60), text(pair[1], 300)];
      })
    }
  };
  if (old) state.products[state.products.indexOf(old)] = product;
  else state.products.push(product);
  return product;
}

function cookieToken(request) {
  const cookieHeader = request.headers.get("cookie") || "";
  return new RegExp("(?:^|;\\s*)" + adminCookie + "=([a-f0-9]{64})(?:;|$)").exec(cookieHeader)?.[1] || "";
}

function sessionCookie(token, age, secure) {
  return adminCookie + "=" + token + "; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=" + age + (secure ? "; Secure" : "");
}

async function validSession(request, env) {
  const token = cookieToken(request);
  if (!token) return false;
  const tokenHash = await sha256(token);
  const session = await env.DB.prepare("SELECT expires_at FROM admin_sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(tokenHash, Date.now()).first();
  return !!session;
}

async function passwordHash(password, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: 120000 }, material, 256));
}

async function credential(env) {
  return env.DB.prepare("SELECT salt, password_hash FROM admin_credentials WHERE id = 1").first();
}

async function loginLock(env, request) {
  const address = request.headers.get("cf-connecting-ip") || "local";
  const clientHash = await sha256(address);
  const row = await env.DB.prepare("SELECT failures, window_started, locked_until FROM admin_login_attempts WHERE client_hash = ?")
    .bind(clientHash).first();
  return { clientHash, row, locked: (row?.locked_until || 0) > Date.now() };
}

async function failedLogin(env, lock) {
  const now = Date.now();
  const sameWindow = lock.row && now - lock.row.window_started <= 60_000;
  const failures = sameWindow ? lock.row.failures + 1 : 1;
  const windowStarted = sameWindow ? lock.row.window_started : now;
  const lockedUntil = failures >= 5 ? now + 60_000 : 0;
  await env.DB.prepare("INSERT INTO admin_login_attempts (client_hash, failures, window_started, locked_until) VALUES (?, ?, ?, ?) ON CONFLICT(client_hash) DO UPDATE SET failures = excluded.failures, window_started = excluded.window_started, locked_until = excluded.locked_until")
    .bind(lock.clientHash, failures, windowStarted, lockedUntil).run();
  return json({ error: lockedUntil ? "Demasiados intentos. Vuelve a probar en un minuto." : "Clave o token incorrecto." }, lockedUntil ? 429 : 401);
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}

async function login(request, env) {
  const lock = await loginLock(env, request);
  if (lock.locked) return json({ error: "Demasiados intentos. Vuelve a probar en un minuto." }, 429);
  const body = await requestJson(request, 8192);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || password.length > 128) return failedLogin(env, lock);

  let current = await credential(env);
  if (!current) {
    const localHost = ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname);
    if (!env.ADMIN_SETUP_TOKEN && !localHost) return json({ error: "Falta configurar el secreto inicial de administración en Cloudflare." }, 503);
    if ((!localHost && !equalText(body.setupToken, env.ADMIN_SETUP_TOKEN)) || password.length < 14) return failedLogin(env, lock);
    const salt = randomHex(16);
    const hash = await passwordHash(password, salt);
    await env.DB.prepare("INSERT OR IGNORE INTO admin_credentials (id, salt, password_hash, created_at) VALUES (1, ?, ?, ?)")
      .bind(salt, hash, Date.now()).run();
    current = await credential(env);
  }
  if (!current || !equalText(await passwordHash(password, current.salt), current.password_hash)) return failedLogin(env, lock);

  await env.DB.prepare("DELETE FROM admin_login_attempts WHERE client_hash = ?").bind(lock.clientHash).run();
  const token = randomHex(32);
  const expiresAt = Date.now() + sessionLifetime;
  await env.DB.prepare("INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)").bind(await sha256(token), expiresAt).run();
  await env.DB.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").bind(Date.now()).run();
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, sessionLifetime / 1000, new URL(request.url).protocol === "https:") });
}

async function uploadPhoto(request, env) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > 2_000_000) throw new StoreError("La foto debe pesar hasta 2 MB.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > 2_000_000) throw new StoreError("La foto debe pesar hasta 2 MB.");
  let extension, contentType;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { extension = "jpg"; contentType = "image/jpeg"; }
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) { extension = "png"; contentType = "image/png"; }
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP") { extension = "webp"; contentType = "image/webp"; }
  if (!extension) throw new StoreError("Usa una imagen JPG, PNG o WebP.");
  const key = "media/" + randomHex(16) + "." + extension;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType, cacheControl: "no-store" } });
  return json({ url: key }, 201);
}

async function mediaResponse(request, env) {
  if (!/^\/media\/[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(new URL(request.url).pathname)) return new Response("Not found", { status: 404 });
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const key = new URL(request.url).pathname.slice(1);
  const state = await readState(env);
  const isPublic = visibleProducts(state).some(product => [product.imagen, product.fotoAdicional, ...product.colors.map(color => color.imagen)].includes(key));
  if (!isPublic && !(await validSession(request, env))) return new Response("Not found", { status: 404 });
  const object = await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

async function adminApi(request, env) {
  const route = new URL(request.url).pathname;
  if (!["GET", "POST"].includes(request.method)) return json({ error: "Método no permitido." }, 405);
  if (request.method === "POST" && !sameOrigin(request)) return json({ error: "Origen no autorizado." }, 403);
  if (request.method === "POST" && route !== "/admin/api/photo" && !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "Formato de solicitud no autorizado." }, 415);
  }

  if (route === "/admin/api/session" && request.method === "GET") {
    const current = await credential(env);
    const localHost = ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname);
    return json({ configured: !!current, setupAvailable: !!env.ADMIN_SETUP_TOKEN || localHost, setupTokenRequired: !!env.ADMIN_SETUP_TOKEN && !localHost, authenticated: await validSession(request, env) });
  }
  if (route === "/admin/api/login" && request.method === "POST") return login(request, env);
  if (route === "/admin/api/logout" && request.method === "POST") {
    const token = cookieToken(request);
    if (token) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0, new URL(request.url).protocol === "https:") });
  }
  if (!(await validSession(request, env))) return json({ error: "Inicia sesión para continuar." }, 401);

  if (route === "/admin/api/catalog" && request.method === "GET") return json(await readState(env));
  if (route === "/admin/api/photo" && request.method === "POST") return uploadPhoto(request, env);
  if (route === "/admin/api/product" && request.method === "POST") {
    const input = await requestJson(request);
    const state = await readState(env);
    const product = saveProduct(state, input);
    const uploads = [product.imagen, product.fotoAdicional, ...product.colors.map(color => color.imagen)]
      .filter(value => value.startsWith("media/"));
    for (const image of uploads) if (!(await env.MEDIA.head(image))) throw new StoreError("Una foto seleccionada ya no está disponible.");
    await writeState(env, state);
    return json({ product });
  }
  if (route === "/admin/api/category" && request.method === "POST") {
    const { name, previous } = await requestJson(request, 8192);
    const state = await readState(env);
    const category = text(name, 60);
    if (["todos", "mayorista"].includes(category.toLowerCase())) throw new StoreError("Ese nombre está reservado.");
    if (state.categories.some(value => value !== previous && value.toLowerCase() === category.toLowerCase())) throw new StoreError("Esa categoría ya existe.");
    if (previous) {
      const index = state.categories.indexOf(previous);
      if (index < 0) throw new StoreError("Esa categoría ya no existe.");
      state.categories[index] = category;
      for (const product of state.products) if (product.categoria === previous) product.categoria = category;
    } else state.categories.push(category);
    await writeState(env, state);
    return json({ categories: state.categories });
  }
  return json({ error: "Ruta no encontrada." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/admin") return Response.redirect(url.origin + "/admin/", 302);
      if (url.pathname === "/admin/") return env.ASSETS.fetch(new Request(new URL("/admin/index.html", url).toString()));
      if (url.pathname.startsWith("/admin/api/")) return await adminApi(request, env);
      if (url.pathname === "/catalogo.js") {
        if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
        const script = await catalogScript(env);
        return new Response(request.method === "HEAD" ? null : script, {
          headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
        });
      }
      if (url.pathname.startsWith("/media/")) return await mediaResponse(request, env);
      return env.ASSETS.fetch(request);
    } catch (error) {
      if (url.pathname.startsWith("/admin/api/")) {
        return json({ error: error instanceof StoreError ? error.message : "No fue posible guardar o leer los datos." }, error instanceof StoreError ? 400 : 500);
      }
      return new Response("No fue posible cargar la tienda.", { status: 500, headers: { "Cache-Control": "no-store" } });
    }
  }
};
