// Shared state, duplicate-safe entry identity, persistence, and real-time cross-tab sync

export const STORAGE_KEY = "spin_wheel_picker_state_v1";
export const CHANNEL_NAME = "spin_wheel_picker_channel_v1";

export const DEFAULT_NAMES = ["Dan", "Rob", "Danny", "Eric", "Carmen"];

let idCounter = 0;

/**
 * Generates a unique internal ID so duplicate names (e.g. two "Eric"s)
 * remain completely distinct in both the wheel and drag-and-drop order.
 */
export function generateId() {
  idCounter += 1;
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `entry_${Date.now().toString(36)}_${idCounter}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/**
 * Cryptographically strong random float in [0, 1).
 */
export function secureRandom() {
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

/**
 * Parse raw textarea text (one name per line) into trimmed non-empty names.
 */
export function parseLines(text) {
  if (typeof text !== "string") return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Convert raw names into entry objects while preserving existing IDs
 * per name occurrence (FIFO). This keeps custom drag-and-drop winner order
 * intact even when the user edits unrelated lines or adds new names.
 */
export function reconcileEntries(rawNames, existingEntries = []) {
  const buckets = new Map();
  for (const entry of existingEntries) {
    if (!entry || typeof entry.name !== "string") continue;
    if (!buckets.has(entry.name)) buckets.set(entry.name, []);
    buckets.get(entry.name).push(entry.id || generateId());
  }

  return rawNames.map((name) => {
    const queue = buckets.get(name);
    const id = queue && queue.length > 0 ? queue.shift() : generateId();
    return { id, name };
  });
}

/**
 * Reconcile customOrderIds against current entries so:
 * - removed entry IDs are dropped
 * - surviving IDs keep their exact dragged order
 * - newly added entry IDs are appended in their current appearance order
 */
export function reconcileOrderIds(entries, existingOrderIds = []) {
  const validIds = new Set(entries.map((e) => e.id));
  const seen = new Set();
  const next = [];

  for (const id of existingOrderIds) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }

  for (const entry of entries) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      next.push(entry.id);
    }
  }

  return next;
}

/**
 * Fisher-Yates shuffle returning a new array.
 * Uses crypto.getRandomValues for unbiased randomness.
 */
export function shuffleArray(items, rng = secureRandom) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Create a clean default state object.
 */
export function createInitialState(names = DEFAULT_NAMES) {
  const entries = names.map((name) => ({ id: generateId(), name }));
  return {
    entries,
    rawText: entries.map((e) => e.name).join("\n"),
    results: [], // Array of { id, name, pickedAt }
    lastWinner: "",
    removeWinnerAfterSpin: true,
    customOrderEnabled: false,
    customOrderIds: entries.map((e) => e.id),
    lastRoundSnapshot: entries.map((e) => ({ ...e })),
    lastRoundOrderIds: entries.map((e) => e.id),
    hideOrderLinkOnWheel: false,
    soundEnabled: true,
    updatedAt: Date.now(),
    rev: 1,
  };
}

/**
 * Normalize any deserialized state object to guarantee valid shape.
 */
export function normalizeState(candidate) {
  if (!candidate || typeof candidate !== "object") {
    return createInitialState();
  }

  const entries = Array.isArray(candidate.entries)
    ? candidate.entries
        .filter((e) => e && typeof e.name === "string" && e.name.trim().length > 0)
        .map((e) => ({
          id: typeof e.id === "string" && e.id ? e.id : generateId(),
          name: e.name.trim(),
        }))
    : [];

  const results = Array.isArray(candidate.results)
    ? candidate.results
        .filter((r) => r && typeof r.name === "string" && r.name.trim().length > 0)
        .map((r) => ({
          id: typeof r.id === "string" && r.id ? r.id : generateId(),
          name: r.name.trim(),
          pickedAt: Number.isFinite(r.pickedAt) ? r.pickedAt : Date.now(),
        }))
    : [];

  const customOrderIds = reconcileOrderIds(
    entries,
    Array.isArray(candidate.customOrderIds) ? candidate.customOrderIds : []
  );

  const lastRoundSnapshot = Array.isArray(candidate.lastRoundSnapshot)
    ? candidate.lastRoundSnapshot
        .filter((e) => e && typeof e.name === "string" && e.name.trim().length > 0)
        .map((e) => ({
          id: typeof e.id === "string" && e.id ? e.id : generateId(),
          name: e.name.trim(),
        }))
    : [];

  const lastRoundOrderIds = reconcileOrderIds(
    lastRoundSnapshot,
    Array.isArray(candidate.lastRoundOrderIds) ? candidate.lastRoundOrderIds : []
  );

  return {
    entries,
    rawText: entries.map((e) => e.name).join("\n"),
    results,
    lastWinner: typeof candidate.lastWinner === "string" ? candidate.lastWinner : "",
    removeWinnerAfterSpin:
      typeof candidate.removeWinnerAfterSpin === "boolean"
        ? candidate.removeWinnerAfterSpin
        : true,
    customOrderEnabled: Boolean(candidate.customOrderEnabled),
    customOrderIds,
    lastRoundSnapshot,
    lastRoundOrderIds,
    hideOrderLinkOnWheel: Boolean(candidate.hideOrderLinkOnWheel),
    soundEnabled:
      typeof candidate.soundEnabled === "boolean" ? candidate.soundEnabled : true,
    updatedAt: Number.isFinite(candidate.updatedAt) ? candidate.updatedAt : Date.now(),
    rev: Number.isFinite(candidate.rev) ? candidate.rev : 1,
  };
}

/**
 * Determine which entry index (in `state.entries`) should win the next spin.
 * - If customOrderEnabled is false (or queue is empty), picks uniformly at random.
 * - If customOrderEnabled is true, picks the FIRST entry ID in `customOrderIds`
 *   that is still present in `entries` (skipping entries already picked when
 *   "remove winner" is unchecked!).
 */
export function selectNextWinnerIndex(state, rng = secureRandom) {
  const { entries, customOrderEnabled, customOrderIds, removeWinnerAfterSpin, results } =
    state;
  const n = entries.length;
  if (n === 0) return -1;

  if (!customOrderEnabled) {
    return Math.floor(rng() * n);
  }

  const orderedIds = reconcileOrderIds(entries, customOrderIds);
  const indexById = new Map(entries.map((entry, idx) => [entry.id, idx]));

  if (removeWinnerAfterSpin) {
    const nextId = orderedIds[0];
    return indexById.has(nextId) ? indexById.get(nextId) : 0;
  }

  // When winners stay on the wheel, track which IDs have already been picked
  // so custom order still marches cleanly through #1 -> #2 -> #3...
  const pickedIds = new Set(results.map((r) => r.id));
  for (const id of orderedIds) {
    if (!pickedIds.has(id) && indexById.has(id)) {
      return indexById.get(id);
    }
  }

  // All entries have been picked once; cycle back through custom order from #1
  const cycleId = orderedIds[results.length % orderedIds.length];
  return indexById.has(cycleId) ? indexById.get(cycleId) : 0;
}

/**
 * Returns the ordered array of entry objects matching customOrderIds.
 */
export function getOrderedEntries(state) {
  const orderedIds = reconcileOrderIds(state.entries, state.customOrderIds);
  const entryById = new Map(state.entries.map((e) => [e.id, e]));
  return orderedIds.map((id) => entryById.get(id)).filter(Boolean);
}

/**
 * Pure state transition when user edits entries text.
 */
export function applyEntriesText(state, rawText) {
  const names = parseLines(rawText);
  const entries = reconcileEntries(names, state.entries);
  const customOrderIds = reconcileOrderIds(entries, state.customOrderIds);

  return {
    ...state,
    entries,
    rawText,
    customOrderIds,
    // Keep snapshot updated whenever the user explicitly edits entries with no results yet
    lastRoundSnapshot:
      state.results.length === 0 ? entries.map((e) => ({ ...e })) : state.lastRoundSnapshot,
    lastRoundOrderIds:
      state.results.length === 0 ? customOrderIds.slice() : state.lastRoundOrderIds,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  };
}

/**
 * Pure state transition for shuffling entries on the wheel.
 * IMPORTANT: customOrderIds is preserved intentionally so shuffling the wheel
 * visually does NOT scramble the user's preset winner order on the Order screen.
 */
export function applyShuffleEntries(state, rng = secureRandom) {
  if (state.entries.length <= 1) return state;
  const shuffled = shuffleArray(state.entries, rng);
  return {
    ...state,
    entries: shuffled,
    rawText: shuffled.map((e) => e.name).join("\n"),
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  };
}

/**
 * Pure state transition when a spin finishes and selects winnerIndex.
 */
export function applySpinWinner(state, winnerIndex) {
  if (winnerIndex < 0 || winnerIndex >= state.entries.length) {
    return state;
  }

  const winner = state.entries[winnerIndex];
  const isFirstSpinOfRound = state.results.length === 0;
  const snapshot = isFirstSpinOfRound
    ? state.entries.map((e) => ({ ...e }))
    : state.lastRoundSnapshot;
  const snapshotOrder = isFirstSpinOfRound
    ? reconcileOrderIds(state.entries, state.customOrderIds)
    : state.lastRoundOrderIds;

  const nextResults = [
    ...state.results,
    { id: winner.id, name: winner.name, pickedAt: Date.now() },
  ];

  let nextEntries = state.entries;
  let nextOrderIds = state.customOrderIds;

  if (state.removeWinnerAfterSpin) {
    nextEntries = state.entries.filter((_, idx) => idx !== winnerIndex);
    nextOrderIds = reconcileOrderIds(nextEntries, state.customOrderIds);
  }

  return {
    ...state,
    entries: nextEntries,
    rawText: nextEntries.map((e) => e.name).join("\n"),
    results: nextResults,
    lastWinner: winner.name,
    customOrderIds: nextOrderIds,
    lastRoundSnapshot: snapshot,
    lastRoundOrderIds: snapshotOrder,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  };
}

/**
 * Clear results and winner readout.
 */
export function applyClearResults(state) {
  return {
    ...state,
    results: [],
    lastWinner: "",
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  };
}

/**
 * Restore the entries and custom order from the start of the round, and clear results.
 */
export function applyRestoreRound(state) {
  const source =
    state.lastRoundSnapshot && state.lastRoundSnapshot.length > 0
      ? state.lastRoundSnapshot
      : state.results.map((r) => ({ id: r.id, name: r.name }));

  if (source.length === 0) {
    return applyClearResults(state);
  }

  const restored = source.map((e) => ({ id: e.id, name: e.name }));
  const restoredOrder = reconcileOrderIds(
    restored,
    state.lastRoundOrderIds && state.lastRoundOrderIds.length > 0
      ? state.lastRoundOrderIds
      : restored.map((e) => e.id)
  );

  return {
    ...state,
    entries: restored,
    rawText: restored.map((e) => e.name).join("\n"),
    results: [],
    lastWinner: "",
    customOrderIds: restoredOrder,
    updatedAt: Date.now(),
    rev: (state.rev || 0) + 1,
  };
}

/**
 * Load persisted state from localStorage safely.
 */
export function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createInitialState();
  }
}

/**
 * Persist state to localStorage safely.
 */
export function persistState(state) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

/**
 * Cross-tab/window real-time sync client using BroadcastChannel + storage event.
 */
export function createSyncClient({ onState, onCommand } = {}) {
  const senderId = generateId();
  let channel = null;

  if (typeof globalThis.BroadcastChannel === "function") {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        const msg = event.data;
        if (!msg || msg.senderId === senderId) return;
        if (msg.type === "STATE_UPDATE" && msg.state && onState) {
          onState(normalizeState(msg.state));
        } else if (msg.type === "COMMAND" && msg.command && onCommand) {
          onCommand(msg.command);
        }
      });
    } catch {
      channel = null;
    }
  }

  const handleStorage = (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue || !onState) return;
    try {
      onState(normalizeState(JSON.parse(event.newValue)));
    } catch {
      // Ignore malformed storage data
    }
  };

  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("storage", handleStorage);
  }

  return {
    publishState(state) {
      persistState(state);
      if (channel) {
        try {
          channel.postMessage({ type: "STATE_UPDATE", senderId, state });
        } catch {
          // Ignore closed channel
        }
      }
    },
    sendCommand(command) {
      if (channel) {
        try {
          channel.postMessage({ type: "COMMAND", senderId, command });
        } catch {
          // Ignore closed channel
        }
      }
    },
    destroy() {
      if (typeof globalThis.removeEventListener === "function") {
        globalThis.removeEventListener("storage", handleStorage);
      }
      if (channel) {
        channel.close();
      }
    },
  };
}
