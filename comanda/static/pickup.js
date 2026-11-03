const renderApplication = render;
const renderOrderFlow = orderFlow;

orderFlow = function (table) {
  const flow = renderOrderFlow({
    ...table,
    items: table.items.filter((item) => item.status !== "ready" || !item.retrieved_at),
  });
  const pending = table.items.filter((item) => ["sent", "preparing", "suspended"].includes(item.status) && item.sent_at);
  if (!flow || !pending.length) return flow;
  const oldest = pending.reduce((first, item) => (Date.parse(item.sent_at) < Date.parse(first.sent_at) ? item : first)).sent_at;
  const clock = createClock(oldest, null).outerHTML;
  return flow.replace(/<\/span>$/, `${clock}</span>`);
};

render = function () {
  renderApplication();
  renderPickupState();
};

let pickupPriorityFirst = false;

function renderPickupBoard() {
  if (!state || !["mozo", "barra"].includes(currentRole)) return;
  const tickets = state.tables
    .filter((table) => table.status === "open")
    .map((table) => ({ ...table, readyItems: table.items.filter((item) => item.status === "ready") }))
    .filter((table) => table.readyItems.length || table.registered_at)
    .sort((left, right) => {
      const leftPriority = left.readyItems.some((item) => item.priority);
      const rightPriority = right.readyItems.some((item) => item.priority);
      if (pickupPriorityFirst && leftPriority !== rightPriority) return rightPriority - leftPriority;
      const firstReady = (table) => Math.min(...table.readyItems.map((item) => Date.parse(item.sent_at || item.ready_at || "") || 0));
      return firstReady(left) - firstReady(right);
    });
  const cards = tickets.map((table) => {
    const groups = new Map();
    table.readyItems.forEach((item) => {
      const detail = [itemModifierText(item), item.note || ""].filter(Boolean).join(" · ");
      const key = `${item.name}|${detail}`;
      const group = groups.get(key) || { name: item.name, detail, quantity: 0, items: [] };
      group.quantity += item.quantity;
      group.items.push(item);
      groups.set(key, group);
    });
    const lines = [...groups.values()].map((group) => {
      const retrieved = group.items.every((item) => item.retrieved_at);
      return `<div class="pickup-board-line"><div><strong>${group.quantity} × ${escapeHtml(group.name)}</strong>${group.detail ? `<span>${escapeHtml(group.detail)}</span>` : ""}</div><button class="button button-small ${retrieved ? "button-secondary" : "button-primary"}" data-action="pickup-retrieve-group" data-table-id="${escapeHtml(table.id)}" data-item-ids="${group.items.filter((item) => !item.retrieved_at).map((item) => escapeHtml(item.id)).join(",")}" ${retrieved ? "disabled" : ""}>${retrieved ? "Retirado ✓" : "Retirado"}</button></div>`;
    }).join("");
    const billableItems = table.items.filter((item) => item.status !== "canceled");
    const allRetrieved = billableItems.length > 0 && billableItems.every((item) => item.status === "ready" && item.retrieved_at);
    const priorityItems = table.readyItems.filter((item) => !item.priority).map((item) => item.id);
    const tableUrlAction = table.registered_at ? `<button class="button button-primary" data-action="release-table" data-table-id="${escapeHtml(table.id)}">Liberar mesa</button>` : `<button class="button button-secondary" data-action="register-table" data-table-id="${escapeHtml(table.id)}" ${!allRetrieved ? "disabled" : ""}>Registrar en caja</button>`;
    const time = Math.min(...table.readyItems.map((item) => Date.parse(item.ready_at || item.sent_at || "") || 0));
    return `<article class="pickup-board-ticket"><header><div><span>${time ? new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(new Date(time)) : "--:--"}</span><h2>${escapeHtml(table.name)}</h2><p>Atiende ${escapeHtml(table.opened_by || "Equipo")}</p></div><strong>${money(tableTotal(table))}</strong></header><div class="pickup-board-lines">${lines || `<p class="order-meta">Pedido registrado en caja.</p>`}</div><footer><button class="button button-small button-secondary" data-action="pickup-priority-table" data-table-id="${escapeHtml(table.id)}" data-item-ids="${priorityItems.map(escapeHtml).join(",")}" ${!priorityItems.length ? "disabled" : ""}>Prioridad ↑</button>${tableUrlAction}</footer></article>`;
  }).join("");
  appRoot.innerHTML = `<div class="page-heading"><div><p class="eyebrow">Salón</p><h1>Pedidos para retirar</h1><p>Los pedidos terminados aparecen primero por orden de llegada.</p></div><button class="button button-secondary" data-action="pickup-priority-order">${pickupPriorityFirst ? "Orden de llegada" : "Prioridad primero ↑"}</button></div><div class="pickup-board-list">${cards || `<section class="section-panel"><div class="empty-state"><h2>No hay pedidos listos</h2><p>Las comandas terminadas por cocina van a aparecer acá.</p></div></section>`}</div>`;
}

function elapsedMinutes(timestamp) {
  const start = Date.parse(timestamp || "");
  return Number.isFinite(start) ? Math.max(0, Math.floor((Date.now() - start) / 60000)) : null;
}

function formatElapsed(minutes) {
  if (minutes === null) return "Tiempo no disponible";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

function formatClock(startTimestamp, endTimestamp) {
  const start = Date.parse(startTimestamp || "");
  if (!Number.isFinite(start)) return "--:--";
  const end = endTimestamp ? Date.parse(endTimestamp) : Date.now();
  const totalSeconds = Math.max(0, Math.floor(((Number.isFinite(end) ? end : Date.now()) - start) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

function clockTone(startTimestamp, endTimestamp) {
  const start = Date.parse(startTimestamp || "");
  if (!Number.isFinite(start)) return "";
  const end = endTimestamp ? Date.parse(endTimestamp) : Date.now();
  const minutes = ((Number.isFinite(end) ? end : Date.now()) - start) / 60000;
  if (minutes <= 15) return "clock-on-time";
  if (minutes <= 25) return "clock-delayed";
  if (minutes <= 35) return "clock-very-late";
  return "clock-critical";
}

function createClock(startTimestamp, endTimestamp, colored = true) {
  const clock = document.createElement("span");
  clock.className = "order-clock";
  clock.dataset.colored = colored ? "1" : "";
  if (colored) clock.classList.add(clockTone(startTimestamp, endTimestamp));
  clock.dataset.start = startTimestamp || "";
  clock.dataset.end = endTimestamp || "";
  clock.textContent = formatClock(startTimestamp, endTimestamp);
  clock.setAttribute("role", "timer");
  return clock;
}

function tickOrderClocks() {
  appRoot.querySelectorAll(".order-clock").forEach((clock) => {
    if (clock.dataset.end) return;
    clock.textContent = formatClock(clock.dataset.start, null);
    if (clock.dataset.colored) clock.className = `order-clock ${clockTone(clock.dataset.start, null)}`;
  });
}

function readyPickupTables() {
  return state.tables
    .filter((table) => table.status === "open")
    .map((table) => ({
      ...table,
      readyItems: table.items.filter((item) => item.status === "ready" && !item.retrieved_at),
    }))
    .filter((table) => table.readyItems.length);
}

function renderReadyNotices(readyTables) {
  readyNoticeElement.hidden = !["mozo", "barra"].includes(currentRole) || readyTables.length === 0;
  readyNoticeElement.replaceChildren();
  if (readyNoticeElement.hidden) return;

  const list = document.createElement("div");
  list.className = "ready-notice-list";
  readyTables.forEach((table) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "ready-notice-table";
    card.dataset.readyTableId = table.id;
    card.setAttribute("aria-label", `${table.name}: ir a retirar el pedido listo`);

    const heading = document.createElement("strong");
    heading.className = "ready-notice-table-name";
    heading.textContent = table.name;
    card.append(heading);

    const products = document.createElement("span");
    products.className = "ready-notice-items";
    products.textContent = table.readyItems
      .map((item) => `${item.quantity} × ${item.name}`)
      .join(" · ");
    card.append(products);

    const timings = document.createElement("span");
    timings.className = "ready-notice-timing";
    timings.textContent = table.readyItems
      .map((item) => `${item.name}: espera ${formatElapsed(elapsedMinutes(item.ready_at || item.sent_at))}`)
      .join(" · ");
    card.append(timings);

    const action = document.createElement("span");
    action.className = "ready-notice-action";
    action.textContent = "Ver mesa →";
    card.append(action);
    list.append(card);
  });
  readyNoticeElement.append(list);
}

function renderTableOrderStatus(table) {
  const tableSection = appRoot.querySelector(".table-section");
  tableSection?.querySelector("#tablePickupNotice")?.remove();
  if (!table || !tableSection) return;

  const tableReadyItems = table.items.filter((item) => item.status === "ready" && !item.retrieved_at);
  if (tableReadyItems.length) {
    const notice = document.createElement("div");
    notice.id = "tablePickupNotice";
    notice.className = "table-pickup-notice";
    notice.setAttribute("role", "status");

    const heading = document.createElement("strong");
    heading.textContent = `${tableReadyItems.length === 1 ? "Un pedido listo" : `${tableReadyItems.length} pedidos listos`} para retirar`;
    notice.append(heading);

    const products = document.createElement("span");
    products.textContent = tableReadyItems.map((item) => `${item.quantity} × ${item.name}`).join(" · ");
    notice.append(products);

    const actions = document.createElement("div");
    actions.className = "table-pickup-actions";
    tableReadyItems.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-primary button-small";
      button.dataset.action = "item-mark-retrieved";
      button.dataset.tableId = table.id;
      button.dataset.itemId = item.id;
      button.textContent = "Retirado";
      actions.append(button);
    });
    notice.append(actions);
    tableSection.insertBefore(notice, tableSection.querySelector(".order-list"));
  }

  table.items.forEach((item) => {
    const row = [...tableSection.querySelectorAll(".order-row")]
      .find((entry) => [...entry.querySelectorAll("[data-item-id]")].some((button) => button.dataset.itemId === item.id));
    if (!row) return;

    const status = row.querySelector(".status");
    if (status && item.status === "ready") {
      if (item.retrieved_at) {
        const time = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(new Date(item.retrieved_at));
        status.textContent = `Retirado${item.retrieved_by ? ` por ${item.retrieved_by}` : ""} · ${time}`;
      } else {
        status.textContent = "Listo para retirar";
      }
    }

    row.querySelector(".order-elapsed")?.remove();
    if (!["sent", "preparing", "suspended", "ready"].includes(item.status) || item.status === "ready" && item.retrieved_at) return;

    const elapsed = document.createElement("div");
    elapsed.className = "order-elapsed";
    if (item.status === "ready") {
      elapsed.append(
        "Tiempo total ",
        createClock(item.sent_at, item.ready_at || null),
        " · esperando retiro ",
        createClock(item.ready_at || item.sent_at, null, false),
      );
    } else {
      const labels = { sent: "En cocina", preparing: "En preparación", suspended: "Demorado" };
      elapsed.append(`${labels[item.status]} · `, createClock(item.sent_at, null));
    }
    row.querySelector(".order-meta")?.after(elapsed);
  });
}

function renderPickupState() {
  if (!state || !currentRole) return;

  const readyTables = readyPickupTables();
  const readyCount = readyTables.reduce((sum, table) => sum + table.readyItems.length, 0);
  const homeReadyCount = appRoot.querySelector(".stats .stat:nth-child(4) .stat-value");
  if (homeReadyCount) homeReadyCount.textContent = String(readyCount);
  renderReadyNotices(readyTables);

  const table = activeView === "table-detail" ? state.tables.find((entry) => entry.id === activeTableId) : null;
  renderTableOrderStatus(table);
}

readyNoticeElement.addEventListener("click", (event) => {
  const card = event.target.closest("[data-ready-table-id]");
  const tableId = card?.dataset.readyTableId;
  if (!tableId || !state?.tables.some((table) => table.id === tableId)) return;
  activeTableId = tableId;
  activeView = "table-detail";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

appRoot.addEventListener("click", async (event) => {
  const groupedPickup = event.target.closest('[data-action="pickup-retrieve-group"]');
  if (groupedPickup) {
    for (const itemId of groupedPickup.dataset.itemIds.split(",").filter(Boolean)) {
      const saved = await sendAction({ type: "item_mark_retrieved", table_id: groupedPickup.dataset.tableId, item_id: itemId, waiter: waiterInput.value.trim() || "Equipo" }, "Pedido marcado como retirado.");
      if (!saved) break;
    }
    return;
  }
  const priorityTable = event.target.closest('[data-action="pickup-priority-table"]');
  if (priorityTable) {
    const ids = priorityTable.dataset.itemIds.split(",").filter(Boolean);
    if (ids.length) await sendAction({ type: "item_priority_bulk", table_id: priorityTable.dataset.tableId, item_ids: ids, priority: true }, "Pedido marcado como prioridad.");
    return;
  }
  if (event.target.closest('[data-action="pickup-priority-order"]')) {
    pickupPriorityFirst = !pickupPriorityFirst;
    renderPickupBoard();
    return;
  }
  const button = event.target.closest('[data-action="item-mark-retrieved"]');
  if (!button) return;
  await sendAction({
    type: "item_mark_retrieved",
    table_id: button.dataset.tableId,
    item_id: button.dataset.itemId,
    waiter: waiterInput.value.trim() || "Equipo",
  }, "Pedido marcado como retirado.");
});

setInterval(() => {
  if (state && currentRole) renderPickupState();
}, 15000);

setInterval(tickOrderClocks, 1000);
