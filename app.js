const money = new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0
});
const cards = document.querySelector("#cards");
const filters = document.querySelector("#filters");
const search = document.querySelector("#search");
const results = document.querySelector("#results");
const checkout = document.querySelector("#checkout");
const form = document.querySelector("#order");
const subtotal = document.querySelector("#subtotal");
const status = document.querySelector("#order-status");
const photoDialog = document.querySelector("#product-photo");
const photoTitle = document.querySelector("#photo-title");
const photoImage = document.querySelector("#photo-image");
const photoControls = document.querySelector("#photo-controls");
const detailAdd = document.querySelector("#detail-add");
const detailLess = document.querySelector("#detail-less");
const detailMore = document.querySelector("#detail-more");
const detailConfirmation = document.querySelector("#detail-confirmation");
const detailNext = document.querySelector("#detail-next");
const detailColor = document.querySelector("#detail-color");
const cart = document.querySelector("#cart");
const cartItems = document.querySelector("#cart-items");
const cartFeedback = document.querySelector("#cart-feedback");
const cartKey = "fulltech-cart";
const productsById = new Map(tienda.productos.flatMap(product => {
  if (!product.colors?.length) return [[product.id, product]];
  return product.colors.map(color => [product.id + "~" + color.id, {
    ...product, id: product.id + "~" + color.id, reference: product.id,
    nombre: product.nombre + " · " + color.nombre, imagen: color.imagen || product.imagen
  }]);
}));
const cartQuantities = loadCart();
let feedbackTimeout;
let activeFilter = "Todos";
let viewedProduct;
let detailUnits = 1;

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function searchable(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function openProductPhoto(product) {
  viewedProduct = product;
  photoTitle.textContent = product.nombre;
  photoImage.src = product.imagen;
  photoImage.alt = product.nombre;
  photoControls.replaceChildren();
  if (product.fotoAdicional) {
    for (const [label, path] of [["Foto del producto", product.imagen], ["Vista adicional", product.fotoAdicional]]) {
      const button = makeElement("button", "filter", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(path === product.imagen));
      button.addEventListener("click", () => {
        photoControls.querySelector('[aria-pressed="true"]').setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        photoImage.src = path;
      });
      photoControls.append(button);
    }
  }
  const detail = detallesProducto[product.id];
  document.querySelector("#detail-description").textContent = detail.resumen;
  const specs = [...detail.datos];
  if (product.precioLive) specs.push(["Precio en vivo", money.format(product.precioLive) + " al apartar durante una transmisión."]);
  if (product.descripcion) specs.push(["Nota del catálogo", product.descripcion]);
  if (product.mayorista) specs.push(["Compra", "Referencia del catálogo mayorista."]);
  const list = document.querySelector("#detail-specs");
  list.replaceChildren(...specs.map(([name, value]) => {
    const item = makeElement("div");
    item.append(makeElement("dt", "", name), makeElement("dd", "", value));
    return item;
  }));
  detailUnits = 1;
  document.querySelector("#detail-color-field").hidden = !product.colors?.length;
  detailColor.replaceChildren(...(product.colors || []).map(color => new Option(color.nombre, product.id + "~" + color.id)));
  updateDetailColor();
  updateDetailQuantity();
  photoDialog.showModal();
  photoDialog.scrollTop = 0;
}

function updateDetailColor() {
  if (detailColor.value) photoImage.src = productsById.get(detailColor.value).imagen;
}

function updateDetailQuantity() {
  const remaining = Math.max(0, 999 - (cartQuantities.get(detailColor.value || viewedProduct.id) || 0));
  detailUnits = Math.min(Math.max(1, detailUnits), remaining);
  document.querySelector("#detail-quantity").textContent = detailUnits;
  document.querySelector("#detail-price").textContent = money.format(viewedProduct.precio * detailUnits);
  detailLess.disabled = detailUnits <= 1;
  detailMore.disabled = detailUnits >= remaining;
  detailAdd.disabled = !detailUnits;
}

function addProduct(product) {
  changeQuantity(product.id, 1);
  cartFeedback.textContent = product.nombre + " agregado al carrito.";
  cartFeedback.hidden = false;
  clearTimeout(feedbackTimeout);
  feedbackTimeout = setTimeout(() => { cartFeedback.hidden = true; }, 2600);
}

function showProducts() {
  const terms = searchable(search.value).trim().split(/\s+/).filter(Boolean);
  const products = tienda.productos.filter(product => {
    const matchesFilter = activeFilter === "Todos" || activeFilter === product.categoria
      || (activeFilter === "Mayorista" && product.mayorista);
    const searchableName = searchable([product.nombre, product.descripcion].filter(Boolean).join(" "));
    return matchesFilter && terms.every(term => searchableName.includes(term));
  });
  results.textContent = new Intl.NumberFormat("es-CO").format(products.length)
    + (products.length === 1 ? " producto" : " productos");
  if (!products.length) {
    cards.replaceChildren(makeElement("p", "description", "No encontramos productos con esa búsqueda."));
    return;
  }
  cards.replaceChildren(...products.map(product => {
    const card = makeElement("article", "card");
    const image = makeElement("img");
    image.src = product.imagen;
    image.alt = product.nombre;
    image.loading = "lazy";
    const viewPhoto = makeElement("button", "product-photo");
    viewPhoto.type = "button";
    viewPhoto.setAttribute("aria-label", "Ver foto y detalles de " + product.nombre);
    viewPhoto.append(image);
    viewPhoto.addEventListener("click", () => openProductPhoto(product));
    const body = makeElement("div", "card-body");
    const hasColors = !!product.colors?.length;
    const action = hasColors ? "Elegir color" : "Agregar al carrito";
    const buy = makeElement("button", "button buy", action);
    buy.type = "button";
    buy.setAttribute("aria-label", action + ": " + product.nombre);
    buy.addEventListener("click", () => hasColors ? openProductPhoto(product) : addProduct(product));
    body.append(
      makeElement("p", "category", product.categoria + (product.mayorista ? " · Mayorista" : "")),
      makeElement("h3", "", product.nombre)
    );
    if (product.descripcion) body.append(makeElement("p", "product-note", product.descripcion));
    const prices = makeElement("div", "product-prices");
    prices.append(makeElement("p", "price", money.format(product.precio)));
    if (product.precioLive) {
      prices.append(makeElement("p", "product-note", money.format(product.precioLive) + " exclusivo al apartar en transmisión en vivo"));
    }
    body.append(prices, buy);
    card.append(viewPhoto, body);
    return card;
  }));
}

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(cartKey));
    return new Map(Object.entries(saved || {}).filter(([id, units]) =>
      productsById.has(id) && Number.isSafeInteger(units) && units > 0 && units <= 999));
  } catch {
    return new Map();
  }
}

function getCart() {
  const lines = [...cartQuantities].map(([id, units]) => ({
    product: productsById.get(id), units
  }));
  return {
    lines,
    units: lines.reduce((sum, line) => sum + line.units, 0),
    total: lines.reduce((sum, line) => sum + line.product.precio * line.units, 0)
  };
}

function changeQuantity(id, change) {
  const units = (cartQuantities.get(id) || 0) + change;
  if (units > 999) return;
  if (units > 0) cartQuantities.set(id, units);
  else cartQuantities.delete(id);
  saveCart();
  renderCart();
}

function saveCart() {
  try {
    localStorage.setItem(cartKey, JSON.stringify(Object.fromEntries(cartQuantities)));
  } catch {
    // The cart still works for this visit when browser storage is unavailable.
  }
}

function renderCart() {
  const { lines, units, total } = getCart();
  document.querySelector("#cart-count").textContent = units;
  document.querySelector("#cart-empty").hidden = units > 0;
  document.querySelector("#cart-summary").hidden = units === 0;
  document.querySelector("#cart-total").textContent = money.format(total);
  const focused = document.activeElement;
  const focusedIndex = [...cartItems.children].findIndex(row => row.contains(focused));
  cartItems.replaceChildren(...lines.map(({ product, units }) => {
    const row = makeElement("li", "cart-item");
    const image = makeElement("img");
    image.src = product.imagen;
    image.alt = "";
    const info = makeElement("div", "cart-item-info");
    info.append(makeElement("strong", "", product.nombre), makeElement("span", "", money.format(product.precio * units)));
    const controls = makeElement("div", "cart-item-controls");
    const actions = [["−", "Reducir cantidad", -1], ["+", "Aumentar cantidad", 1], ["Quitar", "Quitar del carrito", -units]];
    actions.forEach(([label, description, change], index) => {
      const button = makeElement("button", "filter", label);
      button.type = "button";
      button.dataset.action = String(index);
      button.setAttribute("aria-label", description + ": " + product.nombre);
      button.disabled = index === 1 && units === 999;
      button.addEventListener("click", () => changeQuantity(product.id, change));
      if (index === 1) controls.append(makeElement("span", "cart-quantity", String(units)));
      controls.append(button);
    });
    row.dataset.productId = product.id;
    row.append(image, info, controls);
    return row;
  }));
  if (focusedIndex >= 0) {
    const row = [...cartItems.children].find(item => item.dataset.productId === focused.closest("li").dataset.productId)
      || cartItems.children[Math.min(focusedIndex, cartItems.children.length - 1)];
    const replacement = row?.querySelector('[data-action="' + focused.dataset.action + '"]:not(:disabled)');
    (replacement || row?.querySelector("button") || document.querySelector("#close-cart")).focus();
  }
}

function openOrder() {
  const { units, total } = getCart();
  if (!units) return;
  status.hidden = true;
  document.querySelector("#chosen").textContent = units + (units === 1 ? " unidad" : " unidades");
  subtotal.textContent = "Subtotal " + money.format(total);
  cart.close();
  checkout.showModal();
}

function buildOrderMessage(order, details) {
  const notes = details.get("indicaciones").trim();
  return [
    "Hola, Fulltech Store. Quiero consultar este pedido:",
    "",
    "Productos:",
    ...order.lines.map(({ product, units }) =>
      units + " × " + product.nombre + " (" + (product.reference || product.id) + (product.mayorista ? " · Mayorista" : "") + "): "
        + money.format(product.precio * units)),
    "Subtotal de productos: " + money.format(order.total) + " COP",
    "",
    "Nombre: " + details.get("nombre").trim(),
    "Celular: " + details.get("celular").trim(),
    "Ciudad o municipio: " + details.get("ciudad").trim(),
    "Departamento: " + details.get("departamento").trim(),
    "Dirección: " + details.get("direccion").trim(),
    ...(notes ? ["Indicaciones: " + notes] : []),
    "Forma de pago: " + details.get("pago"),
    ...(details.has("comprobante") ? ["Comprobante de pago: lo adjuntaré en este chat."] : []),
    "",
    "El cliente asume el envío: $10.000 COP dentro de Bogotá o $15.000 COP a las afueras. Confirmar zona y total. Gracias."
  ].join("\n");
}

function selectCategory(category) {
  activeFilter = category;
  for (const button of filters.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.textContent === category));
  }
  showProducts();
}

const categories = tienda.categorias || ["Belleza", "Tecnología"];
for (const category of ["Todos", ...categories, "Mayorista"]) {
  const button = makeElement("button", "filter", category);
  button.type = "button";
  button.setAttribute("aria-pressed", String(category === activeFilter));
  button.addEventListener("click", () => selectCategory(category));
  filters.append(button);
}

for (const link of document.querySelectorAll("[data-category]")) {
  link.addEventListener("click", () => {
    search.value = "";
    selectCategory(categories.includes(link.dataset.category) ? link.dataset.category : "Todos");
  });
}

search.addEventListener("input", showProducts);
if (tienda.administracion) {
  let taps = 0;
  let lastTap = 0;
  document.querySelector("#store-logo").addEventListener("click", event => {
    const now = performance.now();
    taps = now - lastTap <= 1500 ? taps + 1 : 1;
    lastTap = now;
    if (taps === 5) {
      event.preventDefault();
      taps = 0;
      window.location.assign("admin");
    }
  });
}
showProducts();
renderCart();
document.querySelector("#open-cart").addEventListener("click", () => cart.showModal());
document.querySelector("#close-cart").addEventListener("click", () => cart.close());
document.querySelector("#start-order").addEventListener("click", openOrder);
document.querySelector("#close-checkout").addEventListener("click", () => checkout.close());
document.querySelector("#edit-cart").addEventListener("click", () => {
  checkout.close();
  cart.showModal();
});
document.querySelector("#close-photo").addEventListener("click", () => photoDialog.close());
detailColor.addEventListener("change", () => {
  updateDetailColor();
  updateDetailQuantity();
});
detailLess.addEventListener("click", () => {
  detailUnits -= 1;
  updateDetailQuantity();
});
detailMore.addEventListener("click", () => {
  detailUnits += 1;
  updateDetailQuantity();
});
detailAdd.addEventListener("click", () => {
  const units = detailUnits;
  const product = productsById.get(detailColor.value || viewedProduct.id);
  changeQuantity(product.id, units);
  detailConfirmation.textContent = units + " × " + product.nombre;
  photoDialog.close();
  detailNext.showModal();
});
document.querySelector("#detail-continue").addEventListener("click", () => detailNext.close());
document.querySelector("#detail-next-close").addEventListener("click", () => detailNext.close());
document.querySelector("#detail-pay").addEventListener("click", () => {
  detailNext.close();
  openOrder();
});

form.addEventListener("submit", event => {
  event.preventDefault();
  const details = new FormData(form);
  const phone = details.get("celular").replace(/\D/g, "");
  if (phone.length < 7 || phone.length > 15 || !["nombre", "ciudad", "departamento", "direccion"].every(field => details.get(field).trim())) {
    status.textContent = "Revisa el celular y completa todos los campos obligatorios.";
    status.hidden = false;
    return;
  }
  if (!/^[1-9]\d{6,14}$/.test(tienda.whatsapp)) {
    status.textContent = "El WhatsApp de la tienda aún está pendiente de configurar.";
    status.hidden = false;
    return;
  }
  const url = new URL("https://wa.me/" + tienda.whatsapp);
  url.searchParams.set("text", buildOrderMessage(getCart(), details));
  window.open(url.href, "_blank", "noopener,noreferrer");
  checkout.close();
  form.reset();
  status.hidden = true;
  cartQuantities.clear();
  saveCart();
  renderCart();
  cartFeedback.hidden = true;
  search.value = "";
  selectCategory("Todos");
  document.querySelector("#open-cart").focus();
});
