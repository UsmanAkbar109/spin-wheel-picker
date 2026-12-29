import assert from "node:assert/strict";
import {
  TWO_PI,
  computeTargetRotation,
  getSliceColor,
  getSliceIndexAtPointer,
  normalizeAngle,
} from "../wheel.js";
import {
  applyClearResults,
  applyEntriesText,
  applyRestoreRound,
  applyShuffleEntries,
  applySpinWinner,
  createInitialState,
  getOrderedEntries,
  selectNextWinnerIndex,
} from "../store.js";

// Deterministic LCG PRNG for reproducible tests
function makeRng(seed = 123456789) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test("Pointer landing math is exact for n=1..50 and every target slice", () => {
  const rng = makeRng(42);
  let checks = 0;
  for (let n = 1; n <= 50; n += 1) {
    const sliceAngle = TWO_PI / n;
    for (let target = 0; target < n; target += 1) {
      for (const startRot of [0, -1.23, 3.77, 19.45]) {
        const finalRot = computeTargetRotation(startRot, target, n, rng);
        assert.ok(finalRot > startRot + TWO_PI * 5, "Wheel must spin forward >= 5 turns");
        const landed = getSliceIndexAtPointer(finalRot, n);
        assert.equal(
          landed,
          target,
          `n=${n}, target=${target}, start=${startRot}, landed=${landed}`
        );

        // Verify landing is strictly away from slice boundaries (within [17%, 83%])
        if (n > 1) {
          const rel = normalizeAngle(-finalRot);
          const offsetFrac = (rel - target * sliceAngle) / sliceAngle;
          assert.ok(
            offsetFrac >= 0.17 && offsetFrac <= 0.83,
            `Unsafe edge landing offset=${offsetFrac} for n=${n}, target=${target}`
          );
        }
        checks += 1;
      }
    }
  }
  console.log(`   (${checks} exact landing checks verified)`);
});

test("Adjacent slice colors never match (including wrap-around)", () => {
  for (let n = 2; n <= 40; n += 1) {
    for (let i = 0; i < n; i += 1) {
      const c1 = getSliceColor(i, n).bg;
      const c2 = getSliceColor((i + 1) % n, n).bg;
      assert.notEqual(c1, c2, `Color collision at n=${n}, slice ${i} -> ${(i + 1) % n}`);
    }
  }
});

test("Duplicate names keep distinct IDs and survive unrelated edits", () => {
  let state = createInitialState(["Dan", "Eric", "Carmen", "Eric", "Rob"]);
  const [danId, eric1Id, carmenId, eric2Id, robId] = state.entries.map((e) => e.id);
  assert.equal(new Set(state.entries.map((e) => e.id)).size, 5);

  // Set custom order: Carmen #1, Eric#2 #2, Dan #3, Rob #4, Eric#1 #5
  state = {
    ...state,
    customOrderEnabled: true,
    customOrderIds: [carmenId, eric2Id, danId, robId, eric1Id],
  };

  // Add a brand new name "Danny" without touching existing names
  state = applyEntriesText(state, "Dan\nEric\nCarmen\nEric\nRob\nDanny");
  assert.equal(state.entries.length, 6);
  assert.equal(state.entries[0].id, danId);
  assert.equal(state.entries[1].id, eric1Id);
  assert.equal(state.entries[2].id, carmenId);
  assert.equal(state.entries[3].id, eric2Id);
  assert.equal(state.entries[4].id, robId);

  // Custom order still starts with Carmen, then Eric#2, ..., with Danny appended last
  const ordered = getOrderedEntries(state);
  assert.deepEqual(
    ordered.map((e) => e.id),
    [carmenId, eric2Id, danId, robId, eric1Id, state.entries[5].id]
  );
});

test("Shuffling wheel entries preserves exact custom winner order", () => {
  const rng = makeRng(999);
  let state = createInitialState(["Dan", "Rob", "Danny", "Eric", "Carmen"]);
  const byName = Object.fromEntries(state.entries.map((e) => [e.name, e.id]));

  // Desired winner order: Dan #1, Carmen #2, Danny #3, Rob #4, Eric #5
  state = {
    ...state,
    customOrderEnabled: true,
    customOrderIds: [byName.Dan, byName.Carmen, byName.Danny, byName.Rob, byName.Eric],
  };

  // Shuffle wheel multiple times
  for (let i = 0; i < 10; i += 1) {
    state = applyShuffleEntries(state, rng);
  }

  // Pick all 5 winners one by one with removal enabled
  const pickedNames = [];
  while (state.entries.length > 0) {
    const idx = selectNextWinnerIndex(state, rng);
    const landed = getSliceIndexAtPointer(
      computeTargetRotation(0, idx, state.entries.length, rng),
      state.entries.length
    );
    assert.equal(landed, idx);
    pickedNames.push(state.entries[landed].name);
    state = applySpinWinner(state, landed);
  }

  assert.deepEqual(pickedNames, ["Dan", "Carmen", "Danny", "Rob", "Eric"]);
  assert.equal(state.entries.length, 0);
  assert.equal(state.lastWinner, "Eric");
  assert.deepEqual(
    state.results.map((r) => r.name),
    ["Dan", "Carmen", "Danny", "Rob", "Eric"]
  );

  // Restore round brings back all 5 names and preserves custom order
  state = applyRestoreRound(state);
  assert.equal(state.entries.length, 5);
  assert.equal(state.results.length, 0);
  assert.equal(state.lastWinner, "");
  assert.deepEqual(
    getOrderedEntries(state).map((e) => e.name),
    ["Dan", "Carmen", "Danny", "Rob", "Eric"]
  );
});

test("Custom order works even when Remove winner after each spin is unchecked", () => {
  const rng = makeRng(7);
  let state = createInitialState(["Dan", "Rob", "Carmen"]);
  const byName = Object.fromEntries(state.entries.map((e) => [e.name, e.id]));
  state = {
    ...state,
    removeWinnerAfterSpin: false,
    customOrderEnabled: true,
    customOrderIds: [byName.Carmen, byName.Dan, byName.Rob],
  };

  const picks = [];
  for (let spin = 0; spin < 5; spin += 1) {
    const idx = selectNextWinnerIndex(state, rng);
    picks.push(state.entries[idx].name);
    state = applySpinWinner(state, idx);
  }

  assert.deepEqual(picks, ["Carmen", "Dan", "Rob", "Carmen", "Dan"]);
  assert.equal(state.entries.length, 3);

  state = applyClearResults(state);
  assert.equal(state.results.length, 0);
  assert.equal(state.lastWinner, "");
  assert.equal(state.entries.length, 3);
});

console.log(`\nAll ${passed} verification suites passed.`);
