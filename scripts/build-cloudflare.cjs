const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const output = path.resolve(root, ".cloudflare-build");
if (output !== path.join(root, ".cloudflare-build")) throw Error("Ruta de compilación no autorizada.");

const source = fs.readFileSync(path.join(root, "dist", "catalogo.js"), "utf8");
const catalog = vm.runInNewContext(source + ";({tienda, detallesProducto})");
const site = path.join(output, "site");
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(site, { recursive: true });
fs.cpSync(path.join(root, "dist"), site, { recursive: true });
fs.cpSync(path.join(root, "admin"), path.join(site, "admin"), { recursive: true });

const seed = { tienda: catalog.tienda, detallesProducto: catalog.detallesProducto };
fs.writeFileSync(path.join(root, "cloudflare", "seed.generated.js"), "export default " + JSON.stringify(seed) + ";\n", "utf8");
console.log("Archivos de Cloudflare preparados.");
