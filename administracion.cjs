const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const production = process.env.NODE_ENV === "production";
if (production && !process.env.FULLTECH_DATA_DIR) throw Error("FULLTECH_DATA_DIR debe apuntar al disco persistente en producción.");
const dir = process.env.FULLTECH_DATA_DIR || path.join(__dirname, ".datos-fulltech");
const db = path.join(dir, "catalogo.json");
const keyFile = path.join(dir, "clave.json");
const seed = vm.runInNewContext(fs.readFileSync(path.join(__dirname,"dist","catalogo.js"),"utf8") + ";[tienda, detallesProducto]");
const sessions = new Map();
let attempts = 0;
let lockedUntil = 0;
function allowedHost(req) {
  const host = (req.headers.host || "").toLowerCase();
  if (!production) return /^localhost:\d+$|^127\.0\.0\.1:\d+$/.test(host);
  const hosts = [process.env.RENDER_EXTERNAL_HOSTNAME, ...(process.env.FULLTECH_ALLOWED_HOSTS || "").split(",")]
    .map(value => (value || "").trim().toLowerCase()).filter(Boolean);
  return hosts.includes(host);
}
function sameOrigin(req) {
  if (!req.headers.origin) return false;
  try {
    const origin = new URL(req.headers.origin);
    const host = (req.headers.host || "").toLowerCase();
    return origin.protocol === (production ? "https:" : "http:") && origin.host.toLowerCase() === host;
  } catch { return false; }
}

function save(file, value) {
  fs.mkdirSync(dir, {recursive:true});
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value), {mode:0o600});
  fs.renameSync(tmp, file);
}
function data() {
  if (fs.existsSync(db)) return JSON.parse(fs.readFileSync(db,"utf8"));
  return {
    categories: [...new Set(seed[0].productos.map(p=>p.categoria))],
    products: seed[0].productos.map(p=>({...p, detail:seed[1][p.id], visible:true, colors:[]}))
  };
}
function visibleProducts(state) {
  return state.products.filter(p=>p.visible && (!p.colors.length || p.colors.some(c=>c.visible)))
    .map(({visible,colors,...p})=>({...p,colors:colors.filter(c=>c.visible)}));
}
function publicScript() {
  const state = data();
  const visible = visibleProducts(state);
  const products = visible.map(({detail,...product})=>product);
  const details = Object.fromEntries(visible.map(p=>[p.id,p.detail]));
  return "const tienda = " + JSON.stringify({whatsapp:seed[0].whatsapp,productos:products,categorias:state.categories,administracion:true})
    + ";\nconst detallesProducto = " + JSON.stringify(details) + ";";
}
function send(res, code, value, headers={}) {
  res.writeHead(code, {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers});
  res.end(JSON.stringify(value));
}
function read(req, limit=2_900_000) {
  return new Promise((resolve,reject)=>{
    let size=0, chunks=[];
    req.on("data", chunk=>{
      size+=chunk.length;
      if (size>limit) { chunks=[]; reject(Error("El archivo o la solicitud supera el tamaño permitido.")); }
      else chunks.push(chunk);
    });
    req.on("error",reject);
    req.on("end",()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));}catch{reject(Error("Datos inválidos."));}});
  });
}
function readBinary(req, limit=2_000_000) {
  return new Promise((resolve,reject)=>{
    let size=0, chunks=[], tooBig=false;
    req.on("data",chunk=>{
      size+=chunk.length;
      if(size>limit){tooBig=true;chunks=[];}else if(!tooBig)chunks.push(chunk);
    });
    req.on("error",reject);
    req.on("end",()=>tooBig?reject(Error("La foto debe pesar hasta 2 MB.")):resolve(Buffer.concat(chunks)));
  });
}
const tokenOf = req => /(?:^|;\s*)fulltech_admin=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
const validSession = req => (sessions.get(tokenOf(req)) || 0) > Date.now();
const cookie = (value,age) => "fulltech_admin="+value+"; Path=/admin; HttpOnly; SameSite=Strict; Max-Age="+age+(production?"; Secure":"");
function validateText(value, max, required=true) {
  if (typeof value!=="string" || value.trim().length>max || (required&&!value.trim())) throw Error("Revisa los campos obligatorios y su longitud.");
  return value.trim();
}
function imageUrl(value, optional=false) {
  if (!value && optional) return "";
  if (typeof value!=="string" || !/^(?:productos\/(?:minorista|mayorista)-\d{2}-[1-4](?:-detalle)?\.jpg|media\/[a-f0-9]{32}\.(?:jpg|png|webp))$/.test(value)) throw Error("Selecciona una foto válida.");
  if(value.startsWith("media/")&&!fs.existsSync(path.join(dir,value)))throw Error("La foto seleccionada ya no está disponible.");
  return value;
}
function amount(value) {
  if(!Number.isSafeInteger(value)||value<1||value>999999999)throw Error("Ingresa un precio válido en pesos.");
  return value;
}
function saveProduct(state, input) {
  const old = state.products.find(p=>p.id===input.id);
  if (input.id && !old) throw Error("El producto ya no existe.");
  if (!state.categories.includes(input.categoria)) throw Error("Selecciona una categoría.");
  if (!Array.isArray(input.colors) || input.colors.length>24 || !Array.isArray(input.detail.datos) || input.detail.datos.length>30) throw Error("Revisa los detalles y colores.");
  const colors = input.colors.map(c=>({
    id: old?.colors.some(o=>o.id===c.id) ? c.id : crypto.randomBytes(8).toString("hex"),
    nombre:validateText(c.nombre,45),
    imagen:imageUrl(c.imagen,true),
    visible:c.visible===true
  }));
  if(new Set(colors.map(c=>c.nombre.toLowerCase())).size!==colors.length || new Set(colors.map(c=>c.id)).size!==colors.length) throw Error("Cada color debe ser único.");
  const product = {
    id: old?.id || crypto.randomUUID(),
    nombre:validateText(input.nombre,140),
    categoria:input.categoria,
    precio:amount(input.precio),
    ...(input.precioLive ? {precioLive:amount(input.precioLive)} : {}),
    imagen:imageUrl(input.imagen),
    fotoAdicional:imageUrl(input.fotoAdicional,true),
    descripcion:validateText(input.descripcion || "",500,false),
    mayorista:input.mayorista===true,
    visible:input.visible===true,
    colors,
    detail:{
      resumen:validateText(input.detail.resumen,1000),
      datos:input.detail.datos.map(([k,v])=>[validateText(k,60),validateText(v,300)])
    }
  };
  if(old) state.products[state.products.indexOf(old)]=product;
  else state.products.push(product);
  return product;
}
function uploadBytes(bytes) {
  if(!bytes.length||bytes.length>2_000_000)throw Error("La foto debe pesar hasta 2 MB.");
  let ext;
  if(bytes.subarray(0,3).equals(Buffer.from([255,216,255])))ext="jpg";
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))ext="png";
  if(bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP")ext="webp";
  if(!ext)throw Error("Usa una imagen JPG, PNG o WebP.");
  const key=crypto.randomBytes(16).toString("hex")+"."+ext;
  fs.mkdirSync(path.join(dir,"media"),{recursive:true});
  fs.writeFileSync(path.join(dir,"media",key),bytes,{mode:0o600,flag:"wx"});
  return "media/"+key;
}
function upload(input) { return uploadBytes(Buffer.from(input.image||"","base64")); }
async function admin(req,res,route) {
  if (!allowedHost(req)) return send(res,403,{error:"Host no autorizado."});
  const contentType=req.headers["content-type"]||"";
  const validBodyType=contentType.startsWith("application/json")||(route==="/admin/api/photo"&&contentType.startsWith("image/"));
  if(req.method==="POST" && (!sameOrigin(req) || !validBodyType))return send(res,403,{error:"Origen no autorizado."});
  const configured=fs.existsSync(keyFile);
  if(route==="/admin/api/session"&&req.method==="GET")return send(res,200,{configured,authenticated:validSession(req)});
  if(route==="/admin/api/login"&&req.method==="POST"){
    if(Date.now()<lockedUntil)return send(res,429,{error:"Demasiados intentos. Vuelve a probar en un minuto."});
    const {password}=await read(req,8192);
    if(typeof password!=="string"||password.length>128||(!configured&&password.length<12))return send(res,400,{error:"La clave inicial debe tener entre 12 y 128 caracteres."});
    const key=fs.existsSync(keyFile)?JSON.parse(fs.readFileSync(keyFile,"utf8")):null;
    const salt=key?.salt||crypto.randomBytes(16).toString("hex");
    const hash=crypto.scryptSync(password,salt,64);
    if(key&&!crypto.timingSafeEqual(hash,Buffer.from(key.hash,"hex"))){
      if(++attempts>=5){lockedUntil=Date.now()+60000;attempts=0;}
      return send(res,401,{error:"Clave incorrecta."});
    }
    if(!key)save(keyFile,{salt,hash:hash.toString("hex")});
    attempts=0;
    const token=crypto.randomBytes(32).toString("hex");
    for(const [id,until] of sessions)if(until<=Date.now())sessions.delete(id);
    sessions.set(token,Date.now()+8*60*60*1000);
    return send(res,200,{ok:true},{"Set-Cookie":cookie(token,28800)});
  }
  if(!validSession(req))return send(res,401,{error:"Inicia sesión para continuar."});
  if(route==="/admin/api/logout"&&req.method==="POST"){
    sessions.delete(tokenOf(req));
    return send(res,200,{ok:true},{"Set-Cookie":cookie("",0)});
  }
  if(route==="/admin/api/catalog"&&req.method==="GET")return send(res,200,data());
  if(route==="/admin/api/photo"&&req.method==="POST"){
    const url=contentType.startsWith("application/json")?upload(await read(req)):uploadBytes(await readBinary(req));
    return send(res,201,{url});
  }
  if(route==="/admin/api/product"&&req.method==="POST"){
    const input=await read(req);
    const state=data();
    const product=saveProduct(state,input);
    save(db,state);
    return send(res,200,{product});
  }
  if(route==="/admin/api/category"&&req.method==="POST"){
    const {name,previous}=await read(req,8192);
    const state=data();
    const category=validateText(name,60);
    if(["todos","mayorista"].includes(category.toLowerCase()))throw Error("Ese nombre está reservado.");
    if(state.categories.some(c=>c!==previous&&c.toLowerCase()===category.toLowerCase()))throw Error("Esa categoría ya existe.");
    if(previous){
      const index=state.categories.indexOf(previous);
      if(index<0)throw Error("Esa categoría ya no existe.");
      state.categories[index]=category;
      for(const p of state.products)if(p.categoria===previous)p.categoria=category;
    } else state.categories.push(category);
    save(db,state);
    return send(res,200,{categories:state.categories});
  }
  return send(res,404,{error:"Ruta no encontrada."});
}
function publicPhoto(route, req) {
  const file=route.replace(/^\//,"");
  const state=data();
  const accessible=visibleProducts(state).some(p=>[p.imagen,p.fotoAdicional,...p.colors.map(c=>c.imagen)].includes(file));
  if (!accessible && !validSession(req)) return null;
  return file.startsWith("media/") ? path.join(dir,file) : path.join(__dirname,"dist",file);
}
module.exports={admin,publicScript,publicPhoto,send};
