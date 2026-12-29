// Controller for the separate drag-and-drop Winner Order screen (order.html)

import {
  applyClearResults,
  applyEntriesText,
  applyRestoreRound,
  createSyncClient,
  getOrderedEntries,
  loadState,
  reconcileOrderIds,
  selectNextWinnerIndex,
  shuffleArray,
} from "./store.js";

const customOrderToggle = document.getElementById("custom-order-toggle");
const modeNote = document.getElementById("mode-note");
const matchWheelBtn = document.getElementById("match-wheel-btn");
const randomizeOrderBtn = document.getElementById("randomize-order-btn");
const restoreRoundBtn = document.getElementById("restore-round-btn");
const remoteSpinBtn = document.getElementById("remote-spin-btn");
const orderEmpty = document.getElementById("order-empty");
const orderList = document.getElementById("order-list");
const orderEntriesInput = document.getElementById("order-entries-input");
const pickedHeading = document.getElementById("picked-heading");
const pickedList = document.getElementById("picked-list");
const orderClearResultsBtn = document.getElementById("order-clear-results-btn");
const hideLinkCheckbox = document.getElementById("hide-link-checkbox");
const syncStatusText = document.getElementById("sync-status-text");

let state = loadState();
let draggedId = null;

const sync = createSyncClient({
  onState(incoming) {
    state = incoming;
    render();
    flashSync("Synced live");
  },
});

function flashSync(label) {
  syncStatusText.textContent = label;
}

function commitState(nextState) {
  state = nextState;
  sync.publishState(state);
  render();
}

function moveOrderItem(sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const current = reconcileOrderIds(state.entries, state.customOrderIds);
  const fromIdx = current.indexOf(sourceId);
  const toIdx = current.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return;

  const updated = current.slice();
  const [moved] = updated.splice(fromIdx, 1);
  updated.splice(toIdx, 0, moved);

  commitState({
    ...state,
    customOrderIds: updated,
    // Automatically enable custom order when the user actively arranges the order
    customOrderEnabled: true,
    lastRoundOrderIds:
      state.results.length === 0 ? updated.slice() : state.lastRoundOrderIds,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
}

function shiftOrderItem(id, direction) {
  const current = reconcileOrderIds(state.entries, state.customOrderIds);
  const idx = current.indexOf(id);
  const targetIdx = idx + direction;
  if (idx === -1 || targetIdx < 0 || targetIdx >= current.length) return;
  moveOrderItem(id, current[targetIdx]);
}

function render() {
  const orderedEntries = getOrderedEntries(state);
  const nextIndexInEntries = state.customOrderEnabled
    ? selectNextWinnerIndex(state)
    : -1;
  const nextWinnerId =
    nextIndexInEntries >= 0 ? state.entries[nextIndexInEntries]?.id : null;

  customOrderToggle.checked = state.customOrderEnabled;
  if (state.customOrderEnabled) {
    const nextEntry = orderedEntries.find((e) => e.id === nextWinnerId);
    modeNote.textContent = nextEntry
      ? `Active — next spin will pick "${nextEntry.name}".`
      : "Active — add entries to begin.";
    modeNote.classList.add("is-active");
  } else {
    modeNote.textContent = "Off — the wheel picks randomly.";
    modeNote.classList.remove("is-active");
  }

  const canonicalText = state.entries.map((e) => e.name).join("\n");
  if (document.activeElement !== orderEntriesInput) {
    orderEntriesInput.value = canonicalText;
  }

  const hasEntries = orderedEntries.length > 0;
  orderEmpty.hidden = hasEntries;
  orderList.hidden = !hasEntries;
  matchWheelBtn.disabled = !hasEntries;
  randomizeOrderBtn.disabled = orderedEntries.length <= 1;
  remoteSpinBtn.disabled = !hasEntries;

  const canRestore =
    state.entries.length === 0 &&
    (state.lastRoundSnapshot.length > 0 || state.results.length > 0);
  restoreRoundBtn.hidden = !canRestore;

  // Render drag-and-drop list
  orderList.innerHTML = "";
  orderedEntries.forEach((entry, idx) => {
    const li = document.createElement("li");
    li.className = "order-item";
    li.draggable = true;
    li.dataset.entryId = entry.id;

    if (state.customOrderEnabled && entry.id === nextWinnerId) {
      li.classList.add("is-next");
    }

    const handle = document.createElement("span");
    handle.className = "drag-handle";
    handle.setAttribute("aria-hidden", "true");
    handle.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>`;

    const rank = document.createElement("span");
    rank.className = "order-rank";
    rank.textContent = String(idx + 1);

    const name = document.createElement("span");
    name.className = "order-name";
    name.textContent = entry.name;

    li.append(handle, rank, name);

    if (state.customOrderEnabled && entry.id === nextWinnerId) {
      const badge = document.createElement("span");
      badge.className = "order-badge";
      badge.textContent = "Next up";
      li.appendChild(badge);
    }

    const moveBtns = document.createElement("div");
    moveBtns.className = "order-move-btns";

    const upBtn = document.createElement("button");
    upBtn.className = "icon-square-btn";
    upBtn.type = "button";
    upBtn.disabled = idx === 0;
    upBtn.setAttribute("aria-label", `Move ${entry.name} up`);
    upBtn.title = "Move up";
    upBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>`;
    upBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      shiftOrderItem(entry.id, -1);
    });

    const downBtn = document.createElement("button");
    downBtn.className = "icon-square-btn";
    downBtn.type = "button";
    downBtn.disabled = idx === orderedEntries.length - 1;
    downBtn.setAttribute("aria-label", `Move ${entry.name} down`);
    downBtn.title = "Move down";
    downBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
    downBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      shiftOrderItem(entry.id, 1);
    });

    moveBtns.append(upBtn, downBtn);
    li.appendChild(moveBtns);

    // Touch / Pen Drag and Drop via grip handle (mobile & tablet)
    handle.addEventListener("pointerdown", (startEvent) => {
      if (startEvent.pointerType === "mouse") return;
      startEvent.preventDefault();
      handle.setPointerCapture(startEvent.pointerId);

      const sourceId = entry.id;
      let targetId = null;
      let lastOverEl = null;
      li.classList.add("is-touch-dragging");

      const clearOver = () => {
        if (lastOverEl) {
          lastOverEl.classList.remove("is-drag-over");
          lastOverEl = null;
        }
      };

      const onMove = (moveEvent) => {
        const elUnder = document.elementFromPoint(
          moveEvent.clientX,
          moveEvent.clientY
        );
        const itemUnder = elUnder?.closest?.(".order-item");
        if (itemUnder && orderList.contains(itemUnder) && itemUnder !== li) {
          if (lastOverEl !== itemUnder) {
            clearOver();
            itemUnder.classList.add("is-drag-over");
            lastOverEl = itemUnder;
          }
          targetId = itemUnder.dataset.entryId || null;
        } else {
          clearOver();
          targetId = null;
        }
      };

      const cleanup = () => {
        li.classList.remove("is-touch-dragging");
        clearOver();
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", cleanup);
      };

      const onUp = () => {
        const dropId = targetId;
        cleanup();
        if (dropId && dropId !== sourceId) {
          moveOrderItem(sourceId, dropId);
        }
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", cleanup);
    });

    // HTML5 Drag and Drop (desktop mouse)
    li.addEventListener("dragstart", (event) => {
      draggedId = entry.id;
      li.classList.add("is-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", entry.id);
    });

    li.addEventListener("dragend", () => {
      draggedId = null;
      li.classList.remove("is-dragging");
      orderList
        .querySelectorAll(".is-drag-over")
        .forEach((el) => el.classList.remove("is-drag-over"));
    });

    li.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (draggedId && draggedId !== entry.id) {
        li.classList.add("is-drag-over");
      }
    });

    li.addEventListener("dragleave", () => {
      li.classList.remove("is-drag-over");
    });

    li.addEventListener("drop", (event) => {
      event.preventDefault();
      li.classList.remove("is-drag-over");
      const sourceId = draggedId || event.dataTransfer.getData("text/plain");
      if (sourceId && sourceId !== entry.id) {
        moveOrderItem(sourceId, entry.id);
      }
    });

    orderList.appendChild(li);
  });

  // Render picked winners summary
  pickedHeading.textContent = `Picked so far (${state.results.length})`;
  orderClearResultsBtn.disabled = state.results.length === 0;
  pickedList.innerHTML = "";
  if (state.results.length === 0) {
    const empty = document.createElement("span");
    empty.className = "mode-note";
    empty.textContent = "No winners picked yet.";
    pickedList.appendChild(empty);
  } else {
    state.results.forEach((r, idx) => {
      const chip = document.createElement("span");
      chip.className = "picked-chip";
      chip.innerHTML = `<span>#${idx + 1}</span> <strong></strong>`;
      chip.querySelector("strong").textContent = r.name;
      pickedList.appendChild(chip);
    });
  }

  hideLinkCheckbox.checked = Boolean(state.hideOrderLinkOnWheel);
}

// Event listeners
customOrderToggle.addEventListener("change", () => {
  commitState({
    ...state,
    customOrderEnabled: customOrderToggle.checked,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

matchWheelBtn.addEventListener("click", () => {
  const matchedOrder = state.entries.map((e) => e.id);
  commitState({
    ...state,
    customOrderIds: matchedOrder,
    lastRoundOrderIds:
      state.results.length === 0 ? matchedOrder.slice() : state.lastRoundOrderIds,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

randomizeOrderBtn.addEventListener("click", () => {
  const shuffledIds = shuffleArray(state.entries.map((e) => e.id));
  commitState({
    ...state,
    customOrderIds: shuffledIds,
    customOrderEnabled: true,
    lastRoundOrderIds:
      state.results.length === 0 ? shuffledIds.slice() : state.lastRoundOrderIds,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

restoreRoundBtn.addEventListener("click", () => {
  commitState(applyRestoreRound(state));
});

remoteSpinBtn.addEventListener("click", () => {
  sync.sendCommand({ type: "TRIGGER_SPIN" });
  flashSync("Spin sent to wheel");
});

orderEntriesInput.addEventListener("input", () => {
  commitState(applyEntriesText(state, orderEntriesInput.value));
});

orderEntriesInput.addEventListener("blur", () => {
  render();
});

orderClearResultsBtn.addEventListener("click", () => {
  commitState(applyClearResults(state));
});

hideLinkCheckbox.addEventListener("change", () => {
  commitState({
    ...state,
    hideOrderLinkOnWheel: hideLinkCheckbox.checked,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    const latest = loadState();
    if ((latest.rev || 0) !== (state.rev || 0)) {
      state = latest;
      render();
    }
  }
});

render();
