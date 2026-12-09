const q = selector => document.querySelector(selector);
const login = q("#login"), panel = q("#panel"), productForm = q("#product-form"), categoryForm = q("#category-form");
let state, editing;
function el(tag,text) { const node=document.createElement(tag); if(text)node.textContent=text; return node; }
function message(text,error=false){ const status=q("#message"); status.textContent=text;status.classList.toggle("error",error); }
async function api(route,body) {
  const options=body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
  const r=await fetch("/admin/api/"+route,options);
  const value=await r.json();
  if(!r.ok)throw Error(value.error);
  return value;
}
async function run(action,event) {
  event?.preventDefault();
  const submit=event?.submitter;
  if(submit)submit.disabled=true;
  try{await action();}catch(error){message(error.message,true);}finally{if(submit)submit.disabled=false;}
}
function options(items){ return items.map(([value,text])=>new Option(text,value)); }
function renderProducts(){
  const query=q("#search").value.trim().toLowerCase(), visibility=q("#visibility").value;
  const items=state.products.filter(p=>(p.nombre+" "+p.id).toLowerCase().includes(query)&&(!visibility||String(p.visible)===visibility));
  q("#products").replaceChildren(...items.map(p=>{
    const row=el("li"), info=el("div"), edit=el("button","Editar");
    const status=p.visible ? (p.colors.length&&!p.colors.some(c=>c.visible)?"Sin colores disponibles":"Visible"):"Oculto";
    info.append(el("strong",p.nombre),el("small",p.categoria+" · "+status));
    edit.type="button";edit.setAttribute("aria-label","Editar "+p.nombre);
    edit.addEventListener("click",()=>openProduct(p));
    row.append(info,edit);return row;
  }));
}
async function refresh(){
  state=await api("catalog");
  categoryForm.elements.previous.replaceChildren(...options([["","Nueva categoría"],...state.categories.map(x=>[x,x])]));
  productForm.elements.categoria.replaceChildren(...options(state.categories.map(x=>[x,x])));
  renderProducts(); panel.hidden=false; login.hidden=true; q("#logout").hidden=false;
}
function field(label,name,value="",type="text"){
  const wrap=el("label",label),input=el("input");
  input.type=type;input.name=name;
  if(type==="checkbox")input.checked=value;else if(type!=="file")input.value=value;
  wrap.append(input);return wrap;
}
function row(parent, fields){
  const item=el("div"),remove=el("button","Quitar");
  item.className="row";remove.type="button";
  remove.addEventListener("click",()=>item.remove());
  item.append(...fields,remove);q(parent).append(item);return item;
}
function addSpec(k="",v=""){row("#specs",[field("Campo","key",k),field("Valor","value",v)]);}
function addColor(c={nombre:"",visible:true,imagen:""}){
  const image=field("Foto del color","image","","file");
  image.querySelector("input").accept="image/jpeg,image/png,image/webp";
  if(c.imagen)image.append(el("small","Foto guardada"));
  const item=row("#colors",[field("Color","color",c.nombre),image,field("Disponible","available",c.visible,"checkbox")]);
  item.dataset.id=c.id||"";item.dataset.image=c.imagen;
}
function openProduct(product){
  editing=product;
  productForm.reset();
  const fields=productForm.elements;
  for(const k of ["nombre","categoria","precio","precioLive","descripcion"])fields[k].value=product[k]??(k==="categoria"?state.categories[0]:"");
  fields.resumen.value=product.detail?.resumen||"";
  fields.visible.checked=product.visible??true;
  fields.mayorista.checked=!!product.mayorista;
  q("#product-title").textContent=product.id?"Editar producto":"Nuevo producto";
  q("#product-reference").textContent=product.id?"Referencia "+product.id:"";
  q("#current-photo").textContent=product.imagen?"Foto guardada":"Selecciona una foto";
  q("#current-extra-photo").textContent=product.fotoAdicional?"Foto guardada":"";
  q("#specs").replaceChildren();q("#colors").replaceChildren();
  product.detail?.datos.forEach(([k,v])=>addSpec(k,v));product.colors?.forEach(addColor);
  productForm.hidden=false;productForm.scrollIntoView();fields.nombre.focus();
}
async function photo(input,fallback){
  const file=input.files[0];
  if(!file)return fallback||"";
  if(file.size>2_000_000)throw Error("Cada foto debe pesar hasta 2 MB.");
  const response=await fetch("/admin/api/photo",{method:"POST",headers:{"Content-Type":file.type},body:file});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  return result.url;
}
login.addEventListener("submit",event=>run(async()=>{await api("login",{password:login.elements.password.value,setupToken:login.elements.setupToken.value});login.reset();await refresh();message("");},event));
q("#logout").addEventListener("click",()=>run(async()=>{await api("logout",{});location.reload();}));
q("#search").addEventListener("input",renderProducts);q("#visibility").addEventListener("change",renderProducts);
q("#new-product").addEventListener("click",()=>openProduct({}));
q("#cancel-product").addEventListener("click",()=>{productForm.hidden=true;q("#new-product").focus();});
q("#new-spec").addEventListener("click",()=>addSpec());q("#new-color").addEventListener("click",()=>addColor());
categoryForm.elements.previous.addEventListener("change",()=>{categoryForm.elements.name.value=categoryForm.elements.previous.value;});
categoryForm.addEventListener("submit",event=>run(async()=>{
  const {name,previous}=categoryForm.elements;
  const result=await api("category",{name:name.value,previous:previous.value});
  const selected=productForm.elements.categoria.value;
  const old=previous.value,newName=name.value.trim();
  await refresh();
  if(!productForm.hidden)productForm.elements.categoria.value=selected===old?newName:selected;
  categoryForm.reset();message("Categoría guardada.");
},event));
productForm.addEventListener("submit",event=>run(async()=>{
  const f=productForm.elements;
  const details=[...q("#specs").children].map(item=>[...item.querySelectorAll("input")].map(i=>i.value));
  const colors=await Promise.all([...q("#colors").children].map(async item=>({
    id:item.dataset.id,nombre:item.querySelector('[name="color"]').value,
    imagen:await photo(item.querySelector('[name="image"]'),item.dataset.image),
    visible:item.querySelector('[name="available"]').checked
  })));
  await api("product",{id:editing.id,nombre:f.nombre.value,categoria:f.categoria.value,precio:Number(f.precio.value),
    precioLive:Number(f.precioLive.value),imagen:await photo(f.imagen,editing.imagen),
    fotoAdicional:f.removeExtra.checked?"":await photo(f.fotoAdicional,editing.fotoAdicional),
    descripcion:f.descripcion.value,mayorista:f.mayorista.checked,visible:f.visible.checked,
    detail:{resumen:f.resumen.value,datos:details},colors});
  await refresh();productForm.hidden=true;message("Producto guardado.");q("#new-product").focus();
},event));
run(async()=>{
  const session=await api("session");
  if(session.authenticated){await refresh();return;}
  const setupToken=q("#setup-token-wrap");
  if(!session.configured&&session.setupAvailable===false){message("Falta configurar el secreto inicial de administración en Cloudflare.",true);return;}
  const cloudflareSetup=!session.configured&&session.setupAvailable===true;
  setupToken.hidden=!cloudflareSetup;
  login.elements.setupToken.required=cloudflareSetup;
  q("#login-title").textContent=session.configured?"Iniciar sesión":cloudflareSetup?"Configurar acceso inicial":"Crear clave de administración";
  const password=login.elements.password;
  password.autocomplete=session.configured?"current-password":"new-password";
  password.minLength=session.configured?1:14;
  if(!session.configured)password.placeholder="Mínimo 14 caracteres";
  login.hidden=false;
});
