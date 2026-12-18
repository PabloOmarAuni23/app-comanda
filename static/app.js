const appRoot = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const dialogForm = document.querySelector("#dialogForm");
const dialogBody = document.querySelector("#dialogBody");
const dialogActions = document.querySelector("#dialogActions");
const toastElement = document.querySelector("#toast");
const syncElement = document.querySelector("#syncState");
const waiterInput = document.querySelector("#waiterName");
const waiterField = document.querySelector(".waiter-field");
let roleButton = document.querySelector("#roleButton");
const ROLE_KEY = "comanda.deviceRole";
const WAITER_KEY = "comanda.waiterName";
const AUDIO_KEY = "comanda.alertAudio";

let state = null;
let activeView = "home";
let activeTableId = null;
let activeCategory = "Todas";
let kitchenTimingFilter = "all";
let pickupPriority = false;
let lastToastTimer;
let deferredInstallPrompt = null;
let requestPending = false;
let deviceRole = localStorage.getItem(ROLE_KEY) || "";
let audioEnabled = localStorage.getItem(AUDIO_KEY) === "true";
let audioContext = null;
let lastDelayedAlertKey = "";
let lastDelayedAlertAt = 0;
let lastReadyAlertKey = "";
let lastReadyAlertAt = 0;

if (!roleButton) {
  roleButton = document.createElement("button");
  roleButton.className = "role-button";
  roleButton.id = "roleButton";
  roleButton.type = "button";
  roleButton.title = "Cambiar puesto";
  waiterField.after(roleButton);
}

waiterInput.value = localStorage.getItem(WAITER_KEY) || "";
waiterInput.addEventListener("change", () => {
  const name = waiterInput.value.trim().slice(0, 40);
  waiterInput.value = name;
  localStorage.setItem(WAITER_KEY, name);
});

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function money(value) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function menuPrice(value) {
  return Number(value) === 0 ? "Consultar" : money(value);
}

function tableTotal(table) {
  return table.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

function statusLabel(status) {
  return ({ free: "Libre", open: "Abierta", cleaning: "Para limpiar", draft: "Sin enviar", sent: "En cocina", preparing: "En proceso", ready: "Listo", suspended: "Demorado" })[status] || status;
}

function showToast(message, error = false) {
  toastElement.textContent = message;
  toastElement.style.background = error ? "#9e4034" : "#202923";
  toastElement.classList.add("show");
  clearTimeout(lastToastTimer);
  lastToastTimer = setTimeout(() => toastElement.classList.remove("show"), 2600);
}

function roleLabel() {
  return deviceRole === "kitchen" ? "Cocina" : deviceRole === "waiter" ? "Mozo" : "Elegir puesto";
}

function viewAllowedForRole(view) {
  if (!deviceRole) return view === "role";
  if (deviceRole === "kitchen") return view === "kitchen";
  return ["home", "tables", "table-detail", "statistics", "kitchen", "pickup", "menu"].includes(view);
}

function setupRoleUi() {
  document.body.dataset.role = deviceRole || "none";
  roleButton.textContent = roleLabel();
  roleButton.hidden = false;
  waiterField.hidden = deviceRole !== "waiter";
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.hidden = !viewAllowedForRole(button.dataset.view);
  });
}

function setDeviceRole(role) {
  deviceRole = role;
  localStorage.setItem(ROLE_KEY, role);
  activeTableId = null;
  activeView = role === "kitchen" ? "kitchen" : "tables";
  setupRoleUi();
  render();
  showToast(role === "kitchen" ? "Esta pantalla quedó como cocina." : "Este dispositivo quedó como mozo.");
}

function renderRoleChoice() {
  document.querySelectorAll(".nav-button").forEach((button) => button.hidden = true);
  waiterField.hidden = true;
  roleButton.textContent = "Elegir puesto";
  appRoot.innerHTML = `<section class="role-choice" aria-label="Elegir puesto">
    <div>
      <p class="eyebrow">Puesto del dispositivo</p>
      <h1>¿Dónde se va a usar esta pantalla?</h1>
      <p>Elegí una vez en cada teléfono o tablet. La app lo recuerda para el próximo turno.</p>
    </div>
    <div class="role-grid">
      <button class="role-card" type="button" data-role-choice="waiter">
        <span class="role-icon" aria-hidden="true">□</span>
        <strong>Mozo</strong>
        <small>Abre mesas, carga pedidos, envía a cocina y cobra.</small>
      </button>
      <button class="role-card kitchen-role" type="button" data-role-choice="kitchen">
        <span class="role-icon" aria-hidden="true">♨</span>
        <strong>Cocina</strong>
        <small>Ve comandas, marca preparación, terminado o demorado.</small>
      </button>
    </div>
  </section>`;
}

function setSyncStatus(online) {
  syncElement.classList.toggle("online", online);
  syncElement.classList.toggle("offline", !online);
  syncElement.lastElementChild.textContent = online ? "Sincronizado" : "Sin conexión";
}

async function loadState(forceRender = false) {
  try {
    const response = await fetch("/api/state", { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo leer la comanda.");
    const nextState = await response.json();
    const changed = !state || nextState.updated_at !== state.updated_at;
    state = nextState;
    setSyncStatus(true);
    if (changed || forceRender) render();
  } catch (error) {
    setSyncStatus(false);
  }
}

async function sendAction(action, successMessage) {
  if (requestPending) return;
  requestPending = true;
  try {
    const response = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No se pudo guardar el cambio.");
    state = result;
    setSyncStatus(true);
    render();
    if (successMessage) showToast(successMessage);
    return true;
  } catch (error) {
    showToast(error.message || "Revisá la conexión e intentá de nuevo.", true);
    await loadState(true);
    return false;
  } finally {
    requestPending = false;
  }
}

function pageHeading(eyebrow, title, subtitle, button = "") {
  return `<div class="page-heading"><div><p class="eyebrow">${escapeHtml(eyebrow)}</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>${button}</div>`;
}

function render() {
  if (!state) return;
  setupRoleUi();
  if (!deviceRole) {
    renderRoleChoice();
    return;
  }
  if (!viewAllowedForRole(activeView)) activeView = deviceRole === "kitchen" ? "kitchen" : "tables";
  updateReadyAlert();
  document.querySelectorAll(".nav-button").forEach((button) => button.classList.toggle("active", button.dataset.view === activeView));
  if (activeView === "home") renderHome();
  if (activeView === "tables") renderTables();
  if (activeView === "table-detail") renderTableDetail();
  if (activeView === "kitchen") renderKitchen();
  if (activeView === "pickup") renderPickup();
  if (activeView === "statistics") renderStatistics();
  if (activeView === "menu") renderMenu();
}

function renderHome() {
  const free = state.tables.filter((table) => table.status === "free").length;
  const open = state.tables.filter((table) => table.status === "open").length;
  const cooking = state.tables.flatMap((table) => table.items).filter((item) => ["sent", "preparing", "suspended"].includes(item.status)).length;
  const ready = state.tables.flatMap((table) => table.items).filter((item) => item.status === "ready").length;
  const tables = state.tables.slice(0, 8).map((table) => `<button class="mini-table ${table.status === "open" ? "occupied" : ""}" data-table="${escapeHtml(table.id)}"><strong>${escapeHtml(table.name)}</strong><span>${table.status === "open" ? money(tableTotal(table)) : statusLabel(table.status)}</span></button>`).join("");
  const liveOrders = state.tables.filter((table) => table.status === "open" && table.items.length).slice(0, 4);
  const activity = liveOrders.length ? liveOrders.map((table) => `<button class="order-row" data-table="${escapeHtml(table.id)}"><span><span class="order-name">${escapeHtml(table.name)}</span><br><span class="order-meta">${table.items.length} ${table.items.length === 1 ? "producto" : "productos"} · ${escapeHtml(table.opened_by)}</span></span><span class="status open">${table.items.some((item) => item.status === "draft") ? "Sin enviar" : "En curso"}</span><span class="order-price">${money(tableTotal(table))}</span></button>`).join("") : `<div class="activity-empty"><div class="empty-mark">⌂</div>Las mesas abiertas van a aparecer acá.</div>`;

  appRoot.innerHTML = `${waiterReadyBanner()}${pageHeading("Resumen del turno", "Comanda del bar", "Mesas, pedidos y cocina se actualizan entre todos los dispositivos.", `<button class="button button-secondary" data-go="statistics">Estadística</button>`)}
    <section class="stats" aria-label="Resumen de mesas y pedidos">
      <div class="stat"><div class="stat-label">Mesas libres</div><div class="stat-value">${free}</div></div>
      <div class="stat"><div class="stat-label">Abiertas</div><div class="stat-value">${open}</div></div>
      <div class="stat"><div class="stat-label">En cocina</div><div class="stat-value accent">${cooking}</div></div>
      <div class="stat"><div class="stat-label">Listos para retirar</div><div class="stat-value">${ready}</div></div>
    </section>
    <div class="home-grid">
      <section class="section-panel"><div class="section-title"><h2>Mesas</h2><button class="text-button" data-go="tables">Ver todas →</button></div><div class="overview-tables">${tables || ""}</div></section>
      <section class="section-panel"><div class="section-title"><h2>Pedidos activos</h2><button class="text-button" data-go="kitchen">Abrir cocina →</button></div><div class="order-list">${activity}</div></section>
    </div>`;
}

function renderStatistics() {
  const pendingSales = Array.isArray(state.pending_sales) ? state.pending_sales : [];
  const closures = Array.isArray(state.sales_closures) ? state.sales_closures : [];
  const totalUnits = pendingSales.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const saleRows = pendingSales.length
    ? pendingSales.map((item) => `<div class="sales-row"><span>${escapeHtml(item.name)}</span><strong>${Number(item.quantity) || 0}</strong></div>`).join("")
    : `<div class="empty-state">Todavía no hay ventas pendientes de cierre.</div>`;
  const history = closures.slice(-6).reverse().map((closure) => {
    const shiftLabel = closure.shift === "morning" ? "Mañana" : "Tarde";
    const closedDate = new Date(closure.closed_at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
    const items = closure.items.map((item) => `<span>${escapeHtml(item.name)} × ${Number(item.quantity) || 0}</span>`).join("");
    return `<article class="sales-closure"><div class="sales-closure-head"><strong>Turno ${shiftLabel}</strong><span>${closedDate}</span></div><div class="sales-closure-items">${items}</div><strong class="sales-closure-total">${Number(closure.total_units) || 0} unidades</strong></article>`;
  }).join("");
  const closeDisabled = pendingSales.length ? "" : "disabled";
  appRoot.innerHTML = `${pageHeading("Ventas", "Estadística", "Unidades de productos cobrados desde el último cierre de turno.", `<button class="button button-secondary" data-go="home">← Inicio</button>`)}
    <section class="section-panel sales-summary"><div class="section-title"><div><h2>Pendiente de cierre</h2><p class="order-meta">${pendingSales.length} productos · ${totalUnits} unidades</p></div></div><div class="sales-list">${saleRows}</div><div class="sales-close-actions"><button class="button button-primary" data-action="sales-close" data-shift="morning" ${closeDisabled}>Cerrar turno mañana y enviar por WhatsApp</button><button class="button button-primary" data-action="sales-close" data-shift="afternoon" ${closeDisabled}>Cerrar turno tarde y enviar por WhatsApp</button></div></section>
    <section class="section-panel sales-history"><div class="section-title"><h2>Últimos cierres</h2></div>${history || `<p class="order-meta">Todavía no hay cierres guardados.</p>`}</section>`;
}

function renderTables() {
  const openCount = state.tables.filter((table) => table.status === "open").length;
  const createButton = `<button class="button button-primary" data-action="add-table">＋ <span>Mesa</span></button>`;
  const tiles = state.tables.map((table) => {
    const description = table.status === "open" ? `${table.items.length} productos · ${money(tableTotal(table))}` : table.status === "cleaning" ? "Cobro registrado" : "Tocá para abrir";
    const caption = table.status === "open" ? `Atiende ${table.opened_by}` : statusLabel(table.status);
    return `<button class="table-tile ${table.status}" data-table="${escapeHtml(table.id)}"><span class="status ${table.status}">${statusLabel(table.status)}</span><strong>${escapeHtml(table.name)}</strong><span class="table-detail">${escapeHtml(description)}</span><span class="table-detail">${escapeHtml(caption)}</span></button>`;
  }).join("");
  appRoot.innerHTML = `${waiterReadyBanner()}${pageHeading("Servicio", "Mesas", `${openCount} abiertas · tocá una mesa para abrirla o ver el pedido.`, createButton)}<div class="table-grid">${tiles}</div>`;
}

function renderPickup() {
  const tickets = state.tables.filter((table) => table.status === "open" && table.items.some((item) => item.status === "ready"));
  tickets.sort((a, b) => (pickupPriority ? Number(b.items.some((i) => i.priority && i.status === "ready")) - Number(a.items.some((i) => i.priority && i.status === "ready")) : 0) || Math.min(...a.items.filter((i) => i.status === "ready").map((i) => Date.parse(i.sent_at || "") || 0)) - Math.min(...b.items.filter((i) => i.status === "ready").map((i) => Date.parse(i.sent_at || "") || 0)));
  const cards = tickets.map((table) => {
    const ready = table.items.filter((item) => item.status === "ready");
    const grouped = new Map();
    ready.forEach((item) => {
      const key = `${item.name}|${item.note || ""}`;
      const entry = grouped.get(key) || { name: item.name, note: item.note, quantity: 0, items: [] };
      entry.quantity += item.quantity;
      entry.items.push(item);
      grouped.set(key, entry);
    });
    const rows = [...grouped.values()].map((group) => `<div class="pickup-line"><strong>${group.quantity} ${escapeHtml(group.name)}</strong>${group.note ? `<span>${escapeHtml(group.note)}</span>` : ""}<button class="button button-small ${group.items.every((item) => item.picked_up) ? "button-secondary" : "button-primary"}" data-action="pickup-group" data-table-id="${escapeHtml(table.id)}" data-item-ids="${group.items.map((item) => escapeHtml(item.id)).join(",")}" data-picked="${group.items.every((item) => item.picked_up)}">${group.items.every((item) => item.picked_up) ? "Retirado ✓" : "Retirado"}</button></div>`).join("");
    const allReady = table.items.length > 0 && table.items.every((item) => item.status === "ready" && item.picked_up);
    const registered = Boolean(table.registered_at);
    const priorityItems = ready.filter((item) => !item.priority);
    return `<article class="pickup-ticket"><header class="pickup-head"><div><span class="ticket-sent-time">${kitchenSentTime(ready[0]?.sent_at)}</span><h2>${escapeHtml(table.name)}</h2><p>Mozo/a ${escapeHtml(table.opened_by)}</p></div><strong>${money(tableTotal(table))}</strong></header><div class="pickup-lines">${rows}</div><footer class="pickup-actions"><button class="button button-small button-secondary" data-action="priority-table" data-table-id="${escapeHtml(table.id)}" data-item-ids="${priorityItems.map((item) => escapeHtml(item.id)).join(",")}" ${priorityItems.length ? "" : "disabled"}>Prioridad ↑</button><button class="button button-secondary" data-action="register-table" data-table-id="${escapeHtml(table.id)}" ${!allReady || registered ? "disabled" : ""}>${registered ? "Registrado en caja ✓" : "Registrar en caja"}</button><button class="button button-primary" data-action="release-table" data-table-id="${escapeHtml(table.id)}" ${!registered ? "disabled" : ""}>Liberar mesa</button></footer></article>`;
  }).join("");
  appRoot.innerHTML = `${pageHeading("Salón", "Pedidos para retirar", "Los pedidos terminados aparecen primero por orden de llegada. Marcá la prioridad cuando necesites cambiar el orden.", `<button class="button button-secondary" data-action="pickup-priority">Prioridad ↑</button>`)}<div class="pickup-list">${cards || `<section class="section-panel"><div class="empty-state"><h2>No hay pedidos listos</h2><p>Cuando cocina termine una comanda, va a aparecer acá.</p></div></section>`}</div>`;
}

function renderTableDetail() {
  const table = state.tables.find((entry) => entry.id === activeTableId);
  if (!table) { activeView = "tables"; renderTables(); return; }
  if (table.status === "cleaning") {
    appRoot.innerHTML = `${waiterReadyBanner()}${pageHeading("Mesa cobrada", table.name, "La cuenta está cerrada. Cuando terminen de limpiar, liberá la mesa.", `<button class="button button-primary" data-action="clean-table" data-table-id="${escapeHtml(table.id)}">✓ Mesa limpia</button>`)}<section class="section-panel"><div class="empty-state"><div class="empty-mark">✓</div><h2>Cuenta cobrada</h2><p>Esta mesa queda visible para todo el equipo hasta marcarla limpia.</p></div></section>`;
    return;
  }
  if (table.status !== "open") { activeView = "tables"; renderTables(); return; }
  const categories = ["Todas", ...new Set(state.menu.filter((dish) => dish.available).map((dish) => dish.category))];
  if (!categories.includes(activeCategory)) activeCategory = "Todas";
  const dishes = state.menu.filter((dish) => dish.available && (activeCategory === "Todas" || dish.category === activeCategory));
  const categoryButtons = categories.map((category) => `<button class="category-button ${category === activeCategory ? "active" : ""}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
  const products = dishes.map((dish) => `<button class="product-button" data-add-product="${escapeHtml(dish.id)}"><strong>${escapeHtml(dish.name)}</strong><span>${escapeHtml(dish.description || dish.category)}</span><b>${menuPrice(dish.price)}</b></button>`).join("");
  const orderRows = table.items.length ? table.items.map((item) => `<div class="order-row"><div><div class="order-name">${item.quantity} × ${escapeHtml(item.name)}</div>${item.note ? `<div class="order-note">${escapeHtml(item.note).replace(/\n/g, "<br>")}</div>` : ""}<div class="order-meta">${item.status === "draft" ? `Agregado por ${escapeHtml(item.added_by)}` : `Tomado por ${escapeHtml(item.added_by)}`}</div></div><span class="status ${item.status}">${statusLabel(item.status)}</span><span class="order-price">${money(item.price * item.quantity)}</span></div>`).join("") : `<div class="empty-state"><div class="empty-mark">＋</div><h2>La mesa está abierta</h2><p>Agregá productos de la carta para empezar.</p></div>`;
  const hasDraft = table.items.some((item) => item.status === "draft");
  const sendButton = hasDraft ? `<button class="button button-primary" data-action="send-order" data-table-id="${escapeHtml(table.id)}">Enviar a cocina</button>` : "";
  const readyButton = table.items.some((item) => item.status === "ready") ? `<button class="button button-secondary" data-go="pickup">Ver retiro</button>` : "";
  const disabledPayMessage = table.items.length && !table.items.every((item) => item.status === "ready") ? `<p class="order-meta">${hasDraft ? "Enviá los productos nuevos a cocina." : "El pedido aparece en Retiro cuando cocina lo termina."}</p>` : "";
  appRoot.innerHTML = `${waiterReadyBanner()}${pageHeading("Pedido de mesa", table.name, `Abierta por ${escapeHtml(table.opened_by)} · Total ${money(tableTotal(table))}`, `<button class="button button-secondary" data-go="tables">← Mesas</button>`)}
    <section class="section-panel"><div class="section-title"><h2>Carta</h2><button class="text-button" data-go="menu">Editar carta →</button></div><div class="category-row">${categoryButtons}</div><div class="product-grid">${products || `<div class="empty-state">No hay productos en esta categoría.</div>`}</div></section>
    <section class="table-section section-panel"><div class="section-title"><h2>Pedido <span class="order-meta">${table.items.length} productos</span></h2><strong>${money(tableTotal(table))}</strong></div><div class="order-list">${orderRows}</div><div class="dialog-actions">${disabledPayMessage}${sendButton}${readyButton}</div></section>`;
}

function kitchenTiming(timestamp) {
  const sentAt = Date.parse(timestamp || "");
  const elapsedMs = Number.isFinite(sentAt) ? Math.max(0, Date.now() - sentAt) : 0;
  const minutes = Math.floor(elapsedMs / 60000);

  if (elapsedMs < 20 * 60000) return { minutes, className: "ticket-on-time", label: "A tiempo · menos de 20 min" };
  if (elapsedMs < 30 * 60000) return { minutes, className: "ticket-delayed", label: "Demorado · 20 a 29 min" };
  if (elapsedMs < 35 * 60000) return { minutes, className: "ticket-very-late", label: "Muy demorado · 30 a 34 min" };
  return { minutes, className: "ticket-cancel-risk", label: "Riesgo de cancelación · más de 35 min" };
}

function kitchenSentTime(timestamp) {
  const sentAt = Date.parse(timestamp || "");
  return Number.isFinite(sentAt)
    ? new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(new Date(sentAt))
    : "--:--";
}

function delayedKitchenItems(activeItems) {
  return activeItems.filter(({ timing }) => timing.className !== "ticket-on-time");
}

function playAlertSound() {
  if (!audioEnabled) return;
  try {
    audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
    oscillator.frequency.setValueAtTime(660, audioContext.currentTime + 0.16);
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.14, audioContext.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.42);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.44);
  } catch (error) {
    audioEnabled = false;
    localStorage.setItem(AUDIO_KEY, "false");
  }
}

function enableAlertAudio() {
  audioEnabled = true;
  localStorage.setItem(AUDIO_KEY, "true");
  playAlertSound();
  showToast("Sonido de alertas activado.");
  render();
}

function updateDelayedAlert(activeItems) {
  if (deviceRole !== "kitchen") return;
  const delayed = delayedKitchenItems(activeItems);
  if (!delayed.length) {
    lastDelayedAlertKey = "";
    return;
  }
  const key = delayed.map(({ table, item, timing }) => `${table.id}:${item.id}:${timing.className}`).sort().join("|");
  const shouldRepeat = Date.now() - lastDelayedAlertAt > 60000;
  if (key !== lastDelayedAlertKey || shouldRepeat) {
    lastDelayedAlertKey = key;
    lastDelayedAlertAt = Date.now();
    playAlertSound();
  }
}

function readyItemsForWaiter() {
  if (!state) return [];
  return state.tables.flatMap((table) => table.items
    .filter((item) => item.status === "ready")
    .map((item) => ({ table, item })));
}

function updateReadyAlert() {
  if (deviceRole !== "waiter") return;
  const ready = readyItemsForWaiter();
  if (!ready.length) {
    lastReadyAlertKey = "";
    return;
  }
  const key = ready.map(({ table, item }) => `${table.id}:${item.id}`).sort().join("|");
  const shouldRepeat = Date.now() - lastReadyAlertAt > 90000;
  if (key !== lastReadyAlertKey || shouldRepeat) {
    lastReadyAlertKey = key;
    lastReadyAlertAt = Date.now();
    playAlertSound();
  }
}

function waiterReadyBanner() {
  if (deviceRole !== "waiter") return "";
  const ready = readyItemsForWaiter();
  if (!ready.length) return "";
  const byTable = ready.reduce((grouped, entry) => {
    grouped.set(entry.table.id, { table: entry.table, count: (grouped.get(entry.table.id)?.count || 0) + 1 });
    return grouped;
  }, new Map());
  const summary = [...byTable.values()].map(({ table, count }) => `${table.name}: ${count}`).join(" · ");
  return `<section class="waiter-alert" role="alert">
    <div><strong>${ready.length} producto${ready.length === 1 ? "" : "s"} listo${ready.length === 1 ? "" : "s"} para retirar</strong><span>${escapeHtml(summary)}</span></div>
    <button class="button button-small ${audioEnabled ? "button-secondary" : "button-primary"}" type="button" data-action="${audioEnabled ? "test-alert-sound" : "enable-alert-audio"}">${audioEnabled ? "Probar sonido" : "Activar sonido"}</button>
  </section>`;
}

function renderKitchen() {
  const tickets = state.tables.filter((table) => table.status === "open" && table.items.some((item) => ["sent", "preparing", "suspended"].includes(item.status)));
  tickets.sort((left, right) => {
    const leftPriority = left.items.some((item) => item.priority && ["sent", "preparing", "suspended"].includes(item.status));
    const rightPriority = right.items.some((item) => item.priority && ["sent", "preparing", "suspended"].includes(item.status));
    if (leftPriority !== rightPriority) return leftPriority ? -1 : 1;
    const leftSentAt = Math.min(...left.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status)).map((item) => Date.parse(item.sent_at || "") || 0));
    const rightSentAt = Math.min(...right.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status)).map((item) => Date.parse(item.sent_at || "") || 0));
    return leftSentAt - rightSentAt;
  });
  const activeItems = tickets.flatMap((table) => table.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status)).map((item) => ({ table, item, timing: kitchenTiming(item.sent_at) })));
  updateDelayedAlert(activeItems);
  const delayedItems = delayedKitchenItems(activeItems);
  const oldestDelayed = delayedItems.slice().sort((left, right) => right.timing.minutes - left.timing.minutes)[0];
  const alertBanner = delayedItems.length ? `<section class="kitchen-alert ${oldestDelayed.timing.className}" role="alert">
    <div><strong>${delayedItems.length} producto${delayedItems.length === 1 ? "" : "s"} demorado${delayedItems.length === 1 ? "" : "s"}</strong><span>Más antiguo: ${escapeHtml(oldestDelayed.table.name)} · ${oldestDelayed.timing.minutes} min · ${escapeHtml(oldestDelayed.item.name)}</span></div>
    <button class="button button-small ${audioEnabled ? "button-secondary" : "button-primary"}" type="button" data-action="${audioEnabled ? "test-alert-sound" : "enable-alert-audio"}">${audioEnabled ? "Probar sonido" : "Activar sonido"}</button>
  </section>` : `<section class="kitchen-alert kitchen-ok"><div><strong>Sin demoras</strong><span>Los avisos aparecen acá cuando un pedido pasa los 20 minutos.</span></div><button class="button button-small ${audioEnabled ? "button-secondary" : "button-primary"}" type="button" data-action="${audioEnabled ? "test-alert-sound" : "enable-alert-audio"}">${audioEnabled ? "Probar sonido" : "Activar sonido"}</button></section>`;
  const countFor = (className) => activeItems.filter(({ timing }) => timing.className === className).length;
  const filters = [["all", "Todos", activeItems.length], ["ticket-on-time", "A tiempo", countFor("ticket-on-time")], ["ticket-delayed", "Demorado", countFor("ticket-delayed")], ["ticket-very-late", "Muy demorado", countFor("ticket-very-late")], ["ticket-cancel-risk", "Crítico", countFor("ticket-cancel-risk")]]
    .map(([key, label, amount]) => `<button class="kitchen-filter ${key === kitchenTimingFilter ? "active" : ""} ${key === "all" ? "" : key}" data-kitchen-filter="${key}" type="button">${label} <span>${amount}</span></button>`).join("");
  const cards = tickets.map((table) => {
    const items = table.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status)).sort((left, right) => Number(Boolean(right.priority)) - Number(Boolean(left.priority)) || (Date.parse(left.sent_at || "") || 0) - (Date.parse(right.sent_at || "") || 0));
    const oldestItem = items.reduce((oldest, item) => (Date.parse(item.sent_at || "") || 0) < (Date.parse(oldest.sent_at || "") || 0) ? item : oldest);
    const timing = kitchenTiming(oldestItem.sent_at);
    if (kitchenTimingFilter !== "all" && timing.className !== kitchenTimingFilter) return "";
    const renderedItems = items.map((item) => {
      const options = item.status === "sent" ? [["sent", "Pendiente"], ["preparing", "En preparación"], ["ready", "Terminado"], ["suspended", "Demorado"]] : item.status === "preparing" ? [["preparing", "En preparación"], ["ready", "Terminado"], ["suspended", "Demorado"]] : [["suspended", "Demorado"], ["preparing", "En preparación"], ["ready", "Terminado"]];
      const optionMarkup = options.map(([value, label]) => `<option value="${value}" ${item.status === value ? "selected" : ""}>${label}</option>`).join("");
      const nextStatus = item.status === "preparing" ? "ready" : "preparing";
      const nextLabel = nextStatus === "preparing" ? "Empezar" : "Terminar producto";
      const priorityToggle = `<label class="priority-toggle"><input type="checkbox" data-action="item-priority" data-table-id="${escapeHtml(table.id)}" data-item-id="${escapeHtml(item.id)}" ${item.priority ? "checked" : ""}><span>Prioridad</span></label>`;
      return `<article class="ticket-item ${item.priority ? "ticket-priority" : ""}"><div class="ticket-product"><span class="ticket-item-quantity">${item.quantity}</span><div><strong>${escapeHtml(item.name)}</strong>${item.note ? `<p class="ticket-note">${escapeHtml(item.note)}</p>` : ""}</div></div><div class="ticket-item-controls"><select class="kitchen-state-select" aria-label="Estado de ${escapeHtml(item.name)}" data-action="item-status-select" data-table-id="${escapeHtml(table.id)}" data-item-id="${escapeHtml(item.id)}">${optionMarkup}</select><button class="kitchen-advance" type="button" title="${nextLabel}" aria-label="${nextLabel}" data-action="item-status" data-table-id="${escapeHtml(table.id)}" data-item-id="${escapeHtml(item.id)}" data-status="${nextStatus}">▶</button></div><div class="ticket-item-priority">${priorityToggle}</div></article>`;
    }).join("");
    return `<section class="kitchen-ticket"><header class="ticket-head ${timing.className}"><div class="ticket-heading-main"><div class="ticket-heading-top"><span class="ticket-sent-time">${kitchenSentTime(oldestItem.sent_at)}</span><span class="kitchen-timer" role="timer" aria-label="Pedido hace ${timing.minutes} minutos: ${timing.label}"><strong>${timing.minutes} min</strong></span></div><h2>${escapeHtml(table.name)}</h2><p>Principal · Atiende ${escapeHtml(table.opened_by)}</p></div><span class="status open">${items.length} prod.</span></header><div class="ticket-items">${renderedItems}</div><footer class="ticket-footer"><span class="ticket-footer-meta">${items.length} pendientes</span><button class="button button-finish-all" data-action="finish-ticket" data-table-id="${escapeHtml(table.id)}">Terminar todo</button></footer></section>`;
  }).join("");
  const readyCount = state.tables.reduce((sum, table) => sum + table.items.filter((item) => item.status === "ready").length, 0);
  appRoot.innerHTML = `<div class="kitchen-board-heading"><div><p class="eyebrow">Producción</p><h1>Cocina</h1></div><span class="status ready">${readyCount} listos</span></div>${alertBanner}<div class="kitchen-toolbar" aria-label="Filtrar comandas">${filters}</div><div class="kitchen-grid">${cards || `<section class="section-panel kitchen-empty"><div class="empty-state"><div class="empty-mark">♨</div><h2>${activeItems.length ? "No hay pedidos en este filtro" : "Cocina al día"}</h2><p>${activeItems.length ? "Elegí otro tiempo para ver las comandas." : "Los pedidos enviados por los mozos van a aparecer acá."}</p></div></section>`}</div>`;
}

function renderMenu() {
  const addButton = `<button class="button button-primary" data-action="add-product">＋ <span>Plato</span></button>`;
  const categories = [...new Set(state.menu.map((dish) => dish.category))];
  const rows = categories.map((category) => {
    const products = state.menu.filter((dish) => dish.category === category).map((dish) => `<article class="menu-row ${dish.available ? "" : "unavailable"}"><div><h3>${escapeHtml(dish.name)}</h3><p>${escapeHtml(dish.description || "Sin descripción")} · ${dish.price === 0 ? "Precio a consultar" : dish.available ? "Disponible" : "Pausado"}</p></div><strong>${menuPrice(dish.price)}</strong><div class="menu-actions"><button class="icon-button" data-action="edit-product" data-menu-id="${escapeHtml(dish.id)}" aria-label="Editar ${escapeHtml(dish.name)}" title="Editar">✎</button><button class="icon-button" data-action="delete-product" data-menu-id="${escapeHtml(dish.id)}" aria-label="Eliminar ${escapeHtml(dish.name)}" title="Eliminar">×</button></div></article>`).join("");
    return `<section class="table-section"><h2 class="menu-category">${escapeHtml(category)}</h2><div class="menu-list">${products}</div></section>`;
  }).join("");
  appRoot.innerHTML = `${pageHeading("Productos y precios", "Carta del bar", `${state.menu.length} productos · los cambios se ven en todos los teléfonos.`, addButton)}${rows || `<section class="section-panel"><div class="empty-state"><h2>La carta está vacía</h2><p>Agregá el primer producto para empezar.</p></div></section>`}`;
}

function showDialog({ eyebrow = "", title, body, submitLabel = "Guardar", onSubmit }) {
  document.querySelector("#dialogEyebrow").textContent = eyebrow;
  document.querySelector("#dialogTitle").textContent = title;
  dialogBody.innerHTML = body;
  dialogActions.innerHTML = `<button class="button button-secondary" type="button" data-close-dialog>Cancelar</button><button class="button button-primary" type="submit">${escapeHtml(submitLabel)}</button>`;
  dialogForm.onsubmit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(dialogForm).entries());
    const completed = await onSubmit(data);
    if (completed) dialog.close();
  };
  dialog.showModal();
  dialog.querySelector("input, textarea, select")?.focus();
}

function showAddTableDialog() {
  showDialog({ eyebrow: "Salón", title: "Agregar mesa", body: `<label class="dialog-field">Nombre o número<input name="name" maxlength="40" placeholder="Por ejemplo: Patio 1" required></label>`, submitLabel: "Agregar mesa", onSubmit: (data) => sendAction({ type: "table_create", name: data.name }, "Mesa agregada.") });
}

function showOpenTableDialog(table) {
  const body = `<label class="dialog-field">Nombre del mozo o moza<input name="waiter" maxlength="40" value="${escapeHtml(waiterInput.value)}" placeholder="Escribí tu nombre" required></label>`;
  showDialog({ eyebrow: table.name, title: "¿Quién abre esta mesa?", body, submitLabel: "Abrir mesa", onSubmit: async (data) => {
    const waiter = data.waiter.trim().slice(0, 40);
    if (!waiter) return false;
    waiterInput.value = waiter;
    const opened = await sendAction({ type: "table_open", table_id: table.id, waiter }, `${table.name} abierta por ${waiter}.`);
    if (opened) {
      activeTableId = table.id;
      activeView = "table-detail";
      render();
    }
    return opened;
  } });
}

function showProductDialog(dish = null) {
  const editing = Boolean(dish);
  const categories = [...new Set(state.menu.map((entry) => entry.category))];
  const categoryOptions = [...new Set([...categories, "Infusiones", "Para acompañar", "Bebidas"])].map((category) => `<option value="${escapeHtml(category)}" ${dish?.category === category ? "selected" : ""}>${escapeHtml(category)}</option>`).join("");
  const body = `<label class="dialog-field">Nombre del producto<input name="name" maxlength="80" value="${escapeHtml(dish?.name || "")}" required></label><label class="dialog-field">Categoría<select name="category" required>${categoryOptions}<option value="__custom">Otra categoría…</option></select></label><label class="dialog-field custom-category" hidden>Nueva categoría<input name="custom_category" maxlength="40"></label><label class="dialog-field">Descripción<textarea name="description" maxlength="120" placeholder="Detalle opcional">${escapeHtml(dish?.description || "")}</textarea></label><label class="dialog-field">Precio en pesos<input name="price" type="number" min="0" step="1" value="${escapeHtml(dish?.price ?? "")}" required></label>${editing ? `<label class="dialog-field">Disponibilidad<select name="available"><option value="true" ${dish.available ? "selected" : ""}>Disponible</option><option value="false" ${!dish.available ? "selected" : ""}>Pausado</option></select></label>` : ""}`;
  showDialog({ eyebrow: editing ? "Editar carta" : "Carta del bar", title: editing ? "Editar producto" : "Nuevo producto", body, submitLabel: editing ? "Guardar cambios" : "Agregar producto", onSubmit: (data) => {
    const category = data.category === "__custom" ? data.custom_category : data.category;
    const action = { type: editing ? "menu_update" : "menu_add", menu_id: dish?.id, name: data.name, category, description: data.description, price: data.price, available: data.available !== "false" };
    return sendAction(action, editing ? "Producto actualizado." : "Producto agregado.");
  } });
  dialogBody.querySelector('select[name="category"]')?.addEventListener("change", (event) => {
    dialogBody.querySelector(".custom-category").hidden = event.target.value !== "__custom";
    if (event.target.value === "__custom") dialogBody.querySelector('input[name="custom_category"]').required = true;
  });
}

function showAddItemDialog(table, dish) {
  const category = String(dish.category || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const description = String(dish.description || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const productName = String(dish.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const isCombo = category.includes("desayun") || category.includes("momentos") || productName.startsWith("momento ");
  const available = state.menu.filter((entry) => entry.available);
  const isInfusion = (entry) => {
    const text = `${entry.name} ${entry.category}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /cafeteria|bebidas calientes|cafe|te |mate cocido|submarino|capuchino|chocolatada/.test(text);
  };
  const infusions = available.filter(isInfusion);
  const isInfusionOrder = isInfusion(dish);
  const accompaniments = available.filter((entry) => String(entry.category || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("acompanar"));
  const beverages = available.filter((entry) => {
    const text = String(entry.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /agua|gaseosa|soda/.test(text);
  });
  const orangeJuice = available.find((entry) => String(entry.name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("jugo de naranja"));
  const steps = [];
  if (isCombo && infusions.length && (category.includes("desayun") || /infusion|cafe|te |mate cocido|submarino|capuchino/.test(`${description} ${productName}`))) {
    steps.push({ key: "infusion", title: "Elegí la infusión", prompt: "¿Qué infusión preparamos? Está incluida en el combo.", options: infusions.map((entry) => ({ value: entry.name, label: entry.name })) });
  }
  if (isCombo && category.includes("desayun")) {
    const breadOptions = productName.includes("avocado")
      ? ["Lactal blanco", "Lactal negro / integral", "Pan de campo", "Tortilla", "Pan francés", "Bollito", "Bollo de rescoldo"]
      : productName.includes("clasico")
        ? ["Dos medialunas", "Tortillas", "Bollito", "Bollo de rescoldo", "Factura", "Otra opción (aclarar en comentarios)"]
        : ["Como figura en la carta", "Lactal blanco", "Lactal negro / integral", "Pan de campo", "Tortilla", "Pan francés", "Bollito", "Bollo de rescoldo", "Otra opción (aclarar en comentarios)"];
    steps.push({ key: "acompanamiento", title: productName.includes("avocado") ? "Elegí el pan" : "Elegí el acompañamiento", prompt: productName.includes("avocado") ? "¿Con qué pan servimos el avocado?" : "¿Con qué pan o acompañamiento lo preparamos?", options: breadOptions.map((value) => ({ value, label: value })) });
  }
  if (!isCombo && isInfusionOrder && accompaniments.length) {
    steps.push({ key: "acompanamiento", title: "Algo para acompañar", prompt: "¿Querés agregar algo para acompañar la infusión? Se cobra al precio de la carta.", options: [{ value: "__none", label: "No agregar acompañamiento", noNote: true }, ...accompaniments.map((entry) => ({ value: entry.id, label: `${entry.name} (+${money(entry.price)})`, extraId: entry.id }))] });
  }
  if (isCombo || isInfusionOrder) {
    const juiceIncluded = isCombo && (description.includes("jugo") || productName.includes("clasico") || productName.includes("avocado"));
    if (orangeJuice) {
      steps.push({
        key: "jugo",
        title: "Jugo de naranja",
        prompt: juiceIncluded ? "El combo lo incluye. ¿Lo servimos?" : "¿Querés agregar jugo de naranja? Se suma al precio de la carta.",
        options: juiceIncluded
          ? [{ value: "Con jugo de naranja", label: "Sí, con jugo" }, { value: "Sin jugo de naranja", label: "No, sin jugo" }]
          : [{ value: "__none", label: "No agregar", noNote: true }, { value: orangeJuice.id, label: `Agregar jugo de naranja (+${money(orangeJuice.price)})`, extraId: orangeJuice.id }],
      });
    }
    if (beverages.length) {
      steps.push({ key: "bebida", title: "Agua o gaseosa", prompt: "¿Querés agregar agua o gaseosa? Se cobra al precio de la carta.", options: [{ value: "__none", label: "No agregar bebida", noNote: true }, ...beverages.map((entry) => ({ value: entry.id, label: `${entry.name} (+${money(entry.price)})`, extraId: entry.id }))] });
    }
  }

  if (!steps.length) {
    const body = `<div class="dialog-product-line"><strong>${escapeHtml(dish.name)}</strong><span>${money(dish.price)} c/u</span></div><label class="dialog-field">Cantidad<div class="quantity-stepper"><button class="quantity-step" type="button" data-quantity-step="-1" aria-label="Disminuir cantidad">−</button><input name="quantity" type="number" min="1" max="99" value="1" inputmode="none" readonly aria-live="polite" required><button class="quantity-step" type="button" data-quantity-step="1" aria-label="Aumentar cantidad">+</button></div></label><label class="priority-field"><input name="priority" type="checkbox"><span>Prioridad</span><small>Preparación rápida</small></label><label class="dialog-field">Comentarios para cocina<textarea name="note" maxlength="240" placeholder="Ej.: sin azúcar, leche bien caliente"></textarea></label>`;
    showDialog({ eyebrow: `${table.name} · ${table.opened_by}`, title: dish.name, body, submitLabel: "Agregar al pedido", onSubmit: (data) => sendAction({ type: "item_add", table_id: table.id, menu_id: dish.id, quantity: data.quantity, note: data.note, priority: data.priority === "on", waiter: waiterInput.value.trim() || table.opened_by }, `${dish.name} agregado.`) });
    return;
  }

  const answers = {};
  let currentStep = 0;
  const renderWizard = () => {
    const isFinal = currentStep >= steps.length;
    const step = steps[currentStep];
    const progress = isFinal ? "Último paso" : `Paso ${currentStep + 1} de ${steps.length + 1}`;
    const selectedSummary = steps.slice(0, currentStep).map((entry) => answers[entry.key] ? `<li><strong>${escapeHtml(entry.title)}:</strong> ${escapeHtml(answers[entry.key])}</li>` : "").join("");
    document.querySelector("#dialogEyebrow").textContent = `${table.name} · ${progress}`;
    document.querySelector("#dialogTitle").textContent = isFinal ? "Comentarios y prioridad" : step.title;
    const stepsMarkup = selectedSummary ? `<div class="order-wizard-summary"><p>Elegido hasta ahora</p><ul>${selectedSummary}</ul></div>` : "";
    const stepMarkup = isFinal
      ? `<div class="dialog-product-line"><strong>${escapeHtml(dish.name)}</strong><span>${money(dish.price)} c/u</span></div><label class="dialog-field">Cantidad<div class="quantity-stepper"><button class="quantity-step" type="button" data-quantity-step="-1" aria-label="Disminuir cantidad">−</button><input name="quantity" type="number" min="1" max="99" value="1" inputmode="none" readonly aria-live="polite" required><button class="quantity-step" type="button" data-quantity-step="1" aria-label="Aumentar cantidad">+</button></div></label><label class="priority-field"><input name="priority" type="checkbox"><span>Prioridad</span><small>Marcar solo si necesita preparación rápida</small></label><label class="dialog-field">Comentarios para cocina<textarea name="comment" maxlength="240" placeholder="Ej.: sin azúcar, leche bien caliente"></textarea></label>`
      : `${stepsMarkup}<p class="order-wizard-prompt">${escapeHtml(step.prompt)}</p><label class="dialog-field">${escapeHtml(step.title)}<select name="wizard-choice" required>${step.options.map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}</select></label>`;
    dialogBody.innerHTML = isFinal ? `${stepsMarkup}${stepMarkup}` : stepMarkup;
    if (!isFinal) {
      const select = dialogBody.querySelector('select[name="wizard-choice"]');
      const previousChoice = step.options.find((option) => option.label === answers[step.key]);
      if (select && previousChoice) select.value = previousChoice.value;
    }
    const backButton = currentStep > 0 ? `<button class="button button-secondary" type="button" data-wizard-back>Volver</button>` : "";
    dialogActions.innerHTML = `<button class="button button-secondary" type="button" data-close-dialog>Cancelar</button>${backButton}<button class="button button-primary" type="submit">${isFinal ? "Agregar al pedido" : "Continuar"}</button>`;
    dialogActions.querySelector("[data-wizard-back]")?.addEventListener("click", () => {
      currentStep = Math.max(0, currentStep - 1);
      renderWizard();
    });
  };
  dialogForm.onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(dialogForm);
    if (currentStep < steps.length) {
      const step = steps[currentStep];
      const option = step.options.find((entry) => entry.value === data.get("wizard-choice"));
      answers[step.key] = option?.noNote ? "" : option?.label || "";
      if (option?.extraId) answers[`${step.key}_extra`] = option.extraId;
      currentStep += 1;
      renderWizard();
      dialogBody.querySelector("select")?.focus();
      return;
    }
    const comments = String(data.get("comment") || "").trim();
    const notes = steps.map((step) => answers[step.key] ? `${step.title}: ${answers[step.key]}` : "").filter(Boolean);
    if (comments) notes.push(`Comentario: ${comments}`);
    const extraIds = [...new Set(Object.entries(answers).filter(([key]) => key.endsWith("_extra")).map(([, value]) => value))];
    const ok = await sendAction({ type: "item_add", table_id: table.id, menu_id: dish.id, quantity: data.get("quantity"), note: notes.join(" · "), extra_menu_ids: extraIds, priority: data.get("priority") === "on", waiter: waiterInput.value.trim() || table.opened_by }, `${dish.name} agregado con sus opciones.`);
    if (ok) dialog.close();
  };
  renderWizard();
  if (!dialog.open) dialog.showModal();
}

function setView(view) {
  if (!viewAllowedForRole(view)) {
    view = deviceRole === "kitchen" ? "kitchen" : "tables";
  }
  activeView = view;
  activeTableId = null;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelector(".main-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button) setView(button.dataset.view);
});

roleButton.addEventListener("click", () => {
  if (!deviceRole || window.confirm("¿Cambiar el puesto de este dispositivo?")) {
    deviceRole = "";
    localStorage.removeItem(ROLE_KEY);
    activeView = "home";
    activeTableId = null;
    setupRoleUi();
    render();
  }
});

appRoot.addEventListener("change", async (event) => {
  const statusSelect = event.target.closest("select[data-action=\"item-status-select\"]");
  if (!statusSelect) return;
  await sendAction({ type: "item_status", table_id: statusSelect.dataset.tableId, item_id: statusSelect.dataset.itemId, status: statusSelect.value });
});

appRoot.addEventListener("click", async (event) => {
  const roleChoice = event.target.closest("[data-role-choice]");
  if (roleChoice) {
    setDeviceRole(roleChoice.dataset.roleChoice);
    return;
  }
  const filterButton = event.target.closest("[data-kitchen-filter]");
  if (filterButton) { kitchenTimingFilter = filterButton.dataset.kitchenFilter; render(); return; }
  const goButton = event.target.closest("[data-go]");
  if (goButton) { setView(goButton.dataset.go); return; }
  const categoryButton = event.target.closest("[data-category]");
  if (categoryButton) { activeCategory = categoryButton.dataset.category; render(); return; }
  const tableButton = event.target.closest("[data-table]");
  if (tableButton) {
    const table = state.tables.find((entry) => entry.id === tableButton.dataset.table);
    if (!table) return;
    if (table.status === "free") {
      showOpenTableDialog(table);
    } else {
      activeTableId = table.id;
      activeView = "table-detail";
      render();
    }
    return;
  }
  const productButton = event.target.closest("[data-add-product]");
  if (productButton && activeView === "table-detail") {
    const table = state.tables.find((entry) => entry.id === activeTableId);
    const dish = state.menu.find((entry) => entry.id === productButton.dataset.addProduct);
    if (table && dish) showAddItemDialog(table, dish);
    return;
  }
  const priorityInput = event.target.closest('input[data-action="item-priority"]');
  if (priorityInput) {
    await sendAction({
      type: "item_priority",
      table_id: priorityInput.dataset.tableId,
      item_id: priorityInput.dataset.itemId,
      priority: priorityInput.checked,
    }, priorityInput.checked ? "Pedido marcado como prioridad." : "Prioridad quitada.");
    return;
  }
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const tableId = actionButton.dataset.tableId;
  if (actionButton.dataset.action === "enable-alert-audio") { enableAlertAudio(); return; }
  if (actionButton.dataset.action === "test-alert-sound") { playAlertSound(); return; }
  if (actionButton.dataset.action === "add-table") showAddTableDialog();
  if (actionButton.dataset.action === "add-product") showProductDialog();
  if (actionButton.dataset.action === "edit-product") {
    const dish = state.menu.find((entry) => entry.id === actionButton.dataset.menuId);
    if (dish) showProductDialog(dish);
  }
  if (actionButton.dataset.action === "delete-product") {
    const dish = state.menu.find((entry) => entry.id === actionButton.dataset.menuId);
    if (dish && window.confirm(`¿Eliminar ${dish.name} de la carta?`)) await sendAction({ type: "menu_delete", menu_id: dish.id }, "Producto eliminado.");
  }
  if (actionButton.dataset.action === "send-order") await sendAction({ type: "order_send", table_id: tableId }, "Pedido enviado a cocina.");
  if (actionButton.dataset.action === "pickup-priority") { pickupPriority = !pickupPriority; renderPickup(); }
  if (actionButton.dataset.action === "priority-table") {
    pickupPriority = true;
    for (const itemId of actionButton.dataset.itemIds.split(",").filter(Boolean)) await sendAction({ type: "item_priority", table_id: tableId, item_id: itemId, priority: true });
    renderPickup();
  }
  if (actionButton.dataset.action === "pickup-group") {
    const picked = actionButton.dataset.picked !== "true";
    for (const itemId of actionButton.dataset.itemIds.split(",")) {
      const ok = await sendAction({ type: "item_pickup", table_id: tableId, item_id: itemId, picked_up: picked });
      if (!ok) break;
    }
  }
  if (actionButton.dataset.action === "register-table") await sendAction({ type: "table_registered", table_id: tableId }, "Cobro registrado en caja.");
  if (actionButton.dataset.action === "release-table") await sendAction({ type: "table_release", table_id: tableId }, "Mesa enviada a limpieza.");
  if (actionButton.dataset.action === "pay-table") {
    if (window.confirm("¿Registrar el cobro y pasar la mesa a limpieza?")) await sendAction({ type: "table_paid", table_id: tableId }, "Cobro registrado. Mesa para limpiar.");
  }
  if (actionButton.dataset.action === "clean-table") {
    const cleaned = await sendAction({ type: "table_clean", table_id: tableId }, "Mesa liberada.");
    if (cleaned) setView("tables");
  }
  if (actionButton.dataset.action === "item-status") {
    await sendAction({ type: "item_status", table_id: tableId, item_id: actionButton.dataset.itemId, status: actionButton.dataset.status });
  }
  if (actionButton.dataset.action === "sales-close") {
    const shift = actionButton.dataset.shift;
    const shiftLabel = shift === "morning" ? "mañana" : "tarde";
    if (!window.confirm(`¿Cerrar el turno ${shiftLabel}? Las ventas actuales quedarán separadas para el siguiente turno.`)) return;
    const whatsappWindow = window.open("about:blank", "_blank");
    const closed = await sendAction({ type: "sales_close", shift }, `Cierre del turno ${shiftLabel} guardado.`);
    if (!closed) { whatsappWindow?.close(); return; }
    const closure = state.sales_closures[state.sales_closures.length - 1];
    const lines = closure.items.map((item) => `• ${item.name}: ${item.quantity}`);
    const message = [`CIERRE TURNO ${shiftLabel.toUpperCase()}`, `Fecha: ${new Date(closure.closed_at).toLocaleString("es-AR")}`, "", "Productos vendidos:", ...lines, "", `Total de unidades: ${closure.total_units}`].join("\n");
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    if (whatsappWindow) whatsappWindow.location.href = whatsappUrl;
    else showToast("El cierre quedó guardado, pero el navegador bloqueó la ventana de WhatsApp.", true);
  }
  if (actionButton.dataset.action === "finish-ticket") {
    const table = state.tables.find((entry) => entry.id === tableId);
    const pendingItems = table?.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status)) || [];
    for (const item of pendingItems) {
      const completed = await sendAction({ type: "item_status", table_id: tableId, item_id: item.id, status: "ready" });
      if (!completed) break;
    }
  }
});

document.querySelector("#dialog").addEventListener("click", (event) => {
  if (event.target.closest("[data-close-dialog]")) dialog.close();
  const stepButton = event.target.closest("[data-quantity-step]");
  if (stepButton) {
    const quantityInput = dialogBody.querySelector('input[name="quantity"]');
    if (!quantityInput) return;
    const current = Number(quantityInput.value) || 1;
    const next = Math.max(Number(quantityInput.min), Math.min(Number(quantityInput.max), current + Number(stepButton.dataset.quantityStep)));
    quantityInput.value = String(next);
  }
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  document.querySelector("#installButton").hidden = false;
});

document.querySelector("#installButton").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  document.querySelector("#installButton").hidden = true;
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
setupRoleUi();
loadState(true);
setInterval(() => loadState(), 2200);
setInterval(() => {
  if (state && activeView === "kitchen") renderKitchen();
}, 5000);
