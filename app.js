// Controller for the main Spin Wheel screen (index.html)

import {
  applyClearResults,
  applyEntriesText,
  applyRestoreRound,
  applyShuffleEntries,
  applySpinWinner,
  createSyncClient,
  loadState,
  selectNextWinnerIndex,
} from "./store.js";
import { SpinWheel, launchConfettiBurst } from "./wheel.js";

const wheelCanvas = document.getElementById("wheel-canvas");
const wheelPointer = document.getElementById("wheel-pointer");
const confettiCanvas = document.getElementById("confetti-canvas");
const winnerText = document.getElementById("winner-text");
const spinBtn = document.getElementById("spin-btn");

const tabEntries = document.getElementById("tab-entries");
const tabResults = document.getElementById("tab-results");
const paneEntries = document.getElementById("pane-entries");
const paneResults = document.getElementById("pane-results");
const entriesCount = document.getElementById("entries-count");
const resultsCount = document.getElementById("results-count");

const entriesInput = document.getElementById("entries-input");
const shuffleBtn = document.getElementById("shuffle-btn");
const removeWinnerCheckbox = document.getElementById("remove-winner-checkbox");

const resultsEmpty = document.getElementById("results-empty");
const resultsList = document.getElementById("results-list");
const clearResultsBtn = document.getElementById("clear-results-btn");
const restoreBtn = document.getElementById("restore-btn");

const soundToggleBtn = document.getElementById("sound-toggle-btn");
const soundIconOn = document.getElementById("sound-icon-on");
const soundIconOff = document.getElementById("sound-icon-off");
const soundLabel = document.getElementById("sound-label");
const orderWindowLink = document.getElementById("order-window-link");

const wheel = new SpinWheel(wheelCanvas, wheelPointer);

let state = loadState();
let pendingRemoteState = null;
let lastRenderedTextarea = null;

function setActiveTab(tab) {
  const isEntries = tab === "entries";
  tabEntries.classList.toggle("is-active", isEntries);
  tabEntries.setAttribute("aria-selected", String(isEntries));
  paneEntries.classList.toggle("is-active", isEntries);

  tabResults.classList.toggle("is-active", !isEntries);
  tabResults.setAttribute("aria-selected", String(!isEntries));
  paneResults.classList.toggle("is-active", !isEntries);
}

function renderWinner(name, animate = false) {
  winnerText.classList.remove("is-pop");
  if (name) {
    winnerText.textContent = `${name} wins!`;
    winnerText.classList.remove("is-empty");
    if (animate) {
      // Force reflow to replay animation cleanly
      void winnerText.offsetWidth;
      winnerText.classList.add("is-pop");
    }
  } else {
    winnerText.textContent = "";
    winnerText.classList.add("is-empty");
  }
}

function render(animateWinner = false) {
  wheel.setSoundEnabled(state.soundEnabled);
  wheel.setEntries(state.entries);

  // Sync textarea without jumping cursor while actively typing
  const canonicalText = state.entries.map((e) => e.name).join("\n");
  if (document.activeElement !== entriesInput || lastRenderedTextarea === null) {
    if (entriesInput.value !== canonicalText) {
      entriesInput.value = canonicalText;
    }
    lastRenderedTextarea = canonicalText;
  }

  entriesCount.textContent = state.entries.length > 0 ? `(${state.entries.length})` : "";
  resultsCount.textContent = state.results.length > 0 ? `(${state.results.length})` : "";

  removeWinnerCheckbox.checked = state.removeWinnerAfterSpin;

  const spinning = wheel.isSpinning();
  spinBtn.disabled = spinning || state.entries.length === 0;
  shuffleBtn.disabled = spinning || state.entries.length <= 1;
  entriesInput.disabled = spinning;

  renderWinner(state.lastWinner, animateWinner);

  // Results list
  resultsList.innerHTML = "";
  const hasResults = state.results.length > 0;
  resultsEmpty.hidden = hasResults;
  resultsList.hidden = !hasResults;
  clearResultsBtn.disabled = spinning || !hasResults;

  state.results.forEach((result, idx) => {
    const li = document.createElement("li");
    li.className = "results-item";
    if (idx === state.results.length - 1) li.classList.add("is-latest");

    const rank = document.createElement("span");
    rank.className = "results-rank";
    rank.textContent = `${idx + 1}.`;

    const name = document.createElement("span");
    name.className = "results-name";
    name.textContent = result.name;

    li.append(rank, name);
    resultsList.appendChild(li);
  });

  // Offer quick restore when the wheel is empty after a completed round
  const canRestore =
    state.entries.length === 0 &&
    (state.lastRoundSnapshot.length > 0 || state.results.length > 0);
  restoreBtn.hidden = !canRestore;
  restoreBtn.disabled = spinning;

  // Sound toggle UI
  soundIconOn.hidden = !state.soundEnabled;
  soundIconOff.hidden = state.soundEnabled;
  soundLabel.textContent = state.soundEnabled ? "Sound" : "Muted";
  soundToggleBtn.setAttribute(
    "aria-pressed",
    String(!state.soundEnabled)
  );

  // Optionally hide the Order setup footer link while screen-sharing
  orderWindowLink.classList.toggle("is-hidden", Boolean(state.hideOrderLinkOnWheel));
}

const sync = createSyncClient({
  onState(incoming) {
    if (wheel.isSpinning()) {
      pendingRemoteState = incoming;
      return;
    }
    state = incoming;
    lastRenderedTextarea = null;
    render(false);
  },
  onCommand(command) {
    if (command?.type === "TRIGGER_SPIN") {
      handleSpin();
    }
  },
});

function commitState(nextState, { animateWinner = false, forceTextarea = false } = {}) {
  state = nextState;
  if (forceTextarea) lastRenderedTextarea = null;
  sync.publishState(state);
  render(animateWinner);
}

async function handleSpin() {
  if (wheel.isSpinning() || state.entries.length === 0) return;

  // Flush any unblurred textarea edit before spinning
  const currentText = entriesInput.value;
  if (currentText !== state.entries.map((e) => e.name).join("\n")) {
    commitState(applyEntriesText(state, currentText));
  }

  const targetIndex = selectNextWinnerIndex(state);
  if (targetIndex < 0) return;

  spinBtn.disabled = true;
  shuffleBtn.disabled = true;
  entriesInput.disabled = true;
  clearResultsBtn.disabled = true;

  // Verify the actual slice sitting underneath the 3 o'clock pointer when stopped
  const verifiedWinnerIndex = await wheel.spinTo(targetIndex, { durationMs: 4400 });

  if (verifiedWinnerIndex >= 0 && verifiedWinnerIndex < state.entries.length) {
    const nextState = applySpinWinner(state, verifiedWinnerIndex);
    commitState(nextState, { animateWinner: true, forceTextarea: true });
    launchConfettiBurst(confettiCanvas);
  }

  // Apply any remote update received while the wheel was spinning
  if (pendingRemoteState) {
    const queued = pendingRemoteState;
    pendingRemoteState = null;
    // Preserve our just-finished spin result if remote state was older
    if ((queued.rev || 0) > (state.rev || 0)) {
      state = queued;
      lastRenderedTextarea = null;
      render(false);
    }
  }
}

// Event listeners
tabEntries.addEventListener("click", () => setActiveTab("entries"));
tabResults.addEventListener("click", () => setActiveTab("results"));

spinBtn.addEventListener("click", handleSpin);
wheelCanvas.addEventListener("click", handleSpin);

entriesInput.addEventListener("input", () => {
  lastRenderedTextarea = entriesInput.value;
  const next = applyEntriesText(state, entriesInput.value);
  state = next;
  sync.publishState(state);
  wheel.setEntries(state.entries);
  entriesCount.textContent = state.entries.length > 0 ? `(${state.entries.length})` : "";
  spinBtn.disabled = wheel.isSpinning() || state.entries.length === 0;
  shuffleBtn.disabled = wheel.isSpinning() || state.entries.length <= 1;
  const canRestore =
    state.entries.length === 0 &&
    (state.lastRoundSnapshot.length > 0 || state.results.length > 0);
  restoreBtn.hidden = !canRestore;
});

entriesInput.addEventListener("blur", () => {
  // Normalize blank/extra whitespace lines cleanly after typing finishes
  lastRenderedTextarea = null;
  render(false);
});

shuffleBtn.addEventListener("click", () => {
  if (wheel.isSpinning() || state.entries.length <= 1) return;
  commitState(applyShuffleEntries(state), { forceTextarea: true });
});

removeWinnerCheckbox.addEventListener("change", () => {
  commitState({
    ...state,
    removeWinnerAfterSpin: removeWinnerCheckbox.checked,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

clearResultsBtn.addEventListener("click", () => {
  if (wheel.isSpinning()) return;
  commitState(applyClearResults(state));
});

restoreBtn.addEventListener("click", () => {
  if (wheel.isSpinning()) return;
  commitState(applyRestoreRound(state), { forceTextarea: true });
  setActiveTab("entries");
});

soundToggleBtn.addEventListener("click", () => {
  commitState({
    ...state,
    soundEnabled: !state.soundEnabled,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  });
});

// Discreet keyboard shortcut Alt+O opens the separate Order setup window
window.addEventListener("keydown", (event) => {
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "o") {
    event.preventDefault();
    window.open("./order.html", "spin_wheel_order_setup", "noopener");
  }
});

// Also resync cleanly whenever returning to this tab
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !wheel.isSpinning()) {
    const latest = loadState();
    if ((latest.rev || 0) !== (state.rev || 0)) {
      state = latest;
      lastRenderedTextarea = null;
      render(false);
    }
  }
});

render(false);
