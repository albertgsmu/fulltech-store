const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg"
};
const port = Number(process.argv[2] || 8080);

http.createServer((request, response) => {
  const route = request.url.split("?")[0];
  const file = route === "/" ? "index.html" : route.slice(1);
  if (!/^(index\.html|styles\.css|app\.js|catalogo\.js|fulltech\.jpg|productos\/(minorista|mayorista)-\d{2}-[1-4](?:-detalle)?\.jpg)$/.test(file)) {
    response.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(__dirname, "dist", file), (error, data) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
      return;
    }
    response.writeHead(200, { "Content-Type": types[path.extname(file)] });
    response.end(request.method === "HEAD" ? undefined : data);
  });
}).listen(port, "127.0.0.1", () => console.log("http://localhost:" + port));
