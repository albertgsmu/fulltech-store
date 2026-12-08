const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const {admin,publicScript,publicPhoto,send} = require("./administracion.cjs");

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp"
};
const port = Number(process.env.PORT || process.argv[2] || 8080);
const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");

http.createServer(async (request, response) => {
  const route = request.url.split("?")[0];
  const file = route === "/" ? "index.html" : route.slice(1);
  try {
    if (route.startsWith("/admin/api/")) return await admin(request,response,route);
    if (!["GET","HEAD"].includes(request.method)) return response.writeHead(405).end();
    if (file === "catalogo.js") {
      const script = publicScript();
      response.writeHead(200,{"Content-Type":types[".js"],"Cache-Control":"no-store"});
      return response.end(request.method === "HEAD" ? undefined : script);
    }
    const adminFiles = {"/admin":"index.html","/admin/":"index.html","/admin/panel.js":"panel.js","/admin/panel.css":"panel.css"};
    let asset;
    if (Object.hasOwn(adminFiles,route)) asset = path.join(__dirname,"admin",adminFiles[route]);
    else if (/^(index\.html|styles\.css|app\.js|fulltech\.jpg)$/.test(file)) asset=path.join(__dirname,"dist",file);
    else if (/^(productos\/(minorista|mayorista)-\d{2}-[1-4](?:-detalle)?\.jpg|media\/[a-f0-9]{32}\.(jpg|png|webp))$/.test(file)) asset=publicPhoto(route,request);
    if (!asset) return response.writeHead(404).end();
    const bytes = await fs.promises.readFile(asset);
    response.writeHead(200,{"Content-Type":types[path.extname(asset)],"X-Content-Type-Options":"nosniff","Cache-Control":"no-store"});
    response.end(request.method === "HEAD" ? undefined : bytes);
  } catch (error) {
    if (route.startsWith("/admin/api/")) return send(response,400,{error:error.code ? "No fue posible guardar o leer los datos." : error.message});
    response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
}).listen(port, host, () => console.log("Fulltech Store escuchando en " + host + ":" + port));
