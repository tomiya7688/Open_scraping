import test from "node:test";
import assert from "node:assert/strict";
import { evaluateStageMemory } from "../dist/index.js";

const MIB = 1024 * 1024;

test("超過なしなら ok:true を返す", () => {
  const r = evaluateStageMemory(
    [
      { stage: "Discovery", rss_bytes: MIB },
      { stage: "Fetch", rss_bytes: 2 * MIB },
    ],
    [
      { stage: "Discovery", max_memory_bytes: 2 * MIB },
      { stage: "Fetch", max_memory_bytes: 4 * MIB },
    ],
  );
  assert.deepEqual(r, { ok: true });
});

test("一段だけ超過すればその段を exceeded に入れる", () => {
  const r = evaluateStageMemory(
    [
      { stage: "Discovery", rss_bytes: MIB },
      { stage: "Store", rss_bytes: 3 * MIB },
    ],
    [
      { stage: "Discovery", max_memory_bytes: 2 * MIB },
      { stage: "Store", max_memory_bytes: 2 * MIB },
    ],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: "Store", rss_bytes: 3 * MIB, max_memory_bytes: 2 * MIB }],
  });
});

test("複数段が超過すれば limits の順にすべて入れる", () => {
  const r = evaluateStageMemory(
    [
      { stage: "Fetch", rss_bytes: 5 * MIB },
      { stage: "Discovery", rss_bytes: 4 * MIB },
      { stage: "Export", rss_bytes: MIB },
    ],
    [
      { stage: "Discovery", max_memory_bytes: 3 * MIB },
      { stage: "Fetch", max_memory_bytes: 4 * MIB },
      { stage: "Export", max_memory_bytes: 2 * MIB },
    ],
  );
  assert.equal(r.ok, false);
  assert.deepEqual(r.exceeded, [
    { stage: "Discovery", rss_bytes: 4 * MIB, max_memory_bytes: 3 * MIB },
    { stage: "Fetch", rss_bytes: 5 * MIB, max_memory_bytes: 4 * MIB },
  ]);
});

test("上限ちょうどは超過にしない", () => {
  const r = evaluateStageMemory(
    [{ stage: "Store", rss_bytes: 2 * MIB }],
    [{ stage: "Store", max_memory_bytes: 2 * MIB }],
  );
  assert.deepEqual(r, { ok: true });
});

test("samples に無い段は超過扱いにしない", () => {
  const r = evaluateStageMemory(
    [{ stage: "Discovery", rss_bytes: MIB }],
    [
      { stage: "Discovery", max_memory_bytes: 2 * MIB },
      { stage: "Export", max_memory_bytes: 1 },
    ],
  );
  assert.deepEqual(r, { ok: true });
});

test("limits に無い段は判定しない", () => {
  const r = evaluateStageMemory(
    [{ stage: "Export", rss_bytes: 100 * MIB }],
    [{ stage: "Store", max_memory_bytes: MIB }],
  );
  assert.deepEqual(r, { ok: true });
});

test("不正な入力は例外を投げる", () => {
  const ok = { stage: "Store", rss_bytes: MIB };
  const lim = { stage: "Store", max_memory_bytes: 2 * MIB };
  assert.throws(() => evaluateStageMemory(null, [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([ok], "x"), TypeError);
  assert.throws(() => evaluateStageMemory([null], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: "", rss_bytes: 1 }], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: 1, rss_bytes: 1 }], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: "Store", rss_bytes: NaN }], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: "Store", rss_bytes: Infinity }], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: "Store", rss_bytes: "1" }], [lim]), TypeError);
  assert.throws(() => evaluateStageMemory([{ stage: "Store", rss_bytes: -1 }], [lim]), RangeError);
  assert.throws(() => evaluateStageMemory([ok], [{ stage: "", max_memory_bytes: 1 }]), TypeError);
  assert.throws(() => evaluateStageMemory([ok], [{ stage: "Store", max_memory_bytes: -5 }]), RangeError);
  assert.throws(() => evaluateStageMemory([ok], [{ stage: "Store", max_memory_bytes: NaN }]), TypeError);
  assert.throws(() => evaluateStageMemory([ok, ok], [lim]), RangeError);
  assert.throws(() => evaluateStageMemory([ok], [lim, lim]), RangeError);
});
