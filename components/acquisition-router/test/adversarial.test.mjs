import assert from "node:assert/strict";
import test from "node:test";

import { normalizeFailure, planAcquisition } from "../acquisition-router.mjs";

// 目的: 10万件の経路を渡しても例外なく、cost 昇順で全件が並ぶこと
test("10万件の経路でも例外なく全件を cost 昇順に並べる", () => {
  const routes = Array.from({ length: 100_000 }, (_, i) => ({
    id: `r${String(i).padStart(6, "0")}`,
    capabilities: ["http"],
    cost: 100_000 - i,
  }));
  const result = planAcquisition({ routes, required: ["http"], failed: [] });
  assert.equal(result.ok, true);
  assert.equal(result.order.length, 100_000);
  assert.equal(result.order[0], "r099999");
});

// 目的: null の入力で例外を投げず、no_capable_route を返すこと
test("planAcquisition(null) は例外なく no_capable_route を返す", () => {
  assert.deepEqual(planAcquisition(null), { ok: false, reason: "no_capable_route" });
});

// 目的: 不正な経路項目（null・数値・配列・id型違い・cost の NaN/Infinity/文字列・capabilities 欠落）を除外し、正しい項目だけを残すこと
test("不正な経路項目は候補から除外される", () => {
  const routes = [
    null, 42, "route", ["a"],
    { id: 1, capabilities: ["http"], cost: 1 },
    { id: "nan", capabilities: ["http"], cost: NaN },
    { id: "inf", capabilities: ["http"], cost: Infinity },
    { id: "str", capabilities: ["http"], cost: "1" },
    { id: "nocap", cost: 1 },
    { id: "good", capabilities: ["http"], cost: 5 },
  ];
  assert.deepEqual(planAcquisition({ routes, required: ["http"], failed: [] }), { ok: true, order: ["good"] });
});

// 目的: required と failed が非配列、または空入力のとき、例外なく空として扱うこと
test("required・failed の非配列と空入力を例外なく扱う", () => {
  const routes = [{ id: "b", capabilities: [], cost: 2 }, { id: "a", capabilities: [], cost: 2 }];
  assert.deepEqual(planAcquisition({ routes, required: "http", failed: null }), { ok: true, order: ["a", "b"] });
  assert.deepEqual(planAcquisition(), { ok: false, reason: "no_capable_route" });
});

// 目的: 同じ id の重複経路があっても例外なく両方を並べ、全経路が失敗済みなら no_capable_route を返すこと
test("重複 id は両方並び、全失敗なら no_capable_route", () => {
  const dup = [{ id: "a", capabilities: [], cost: 1 }, { id: "a", capabilities: [], cost: 1 }];
  assert.deepEqual(planAcquisition({ routes: dup, required: [], failed: [] }), { ok: true, order: ["a", "a"] });
  assert.deepEqual(planAcquisition({ routes: dup, required: [], failed: ["a"] }), { ok: false, reason: "no_capable_route" });
});

// 目的: 10万文字の失敗文字列の末尾に timeout があっても例外なく timeout と判定すること
test("10万文字の失敗文字列でも timeout を判定する", () => {
  const raw = "x".repeat(100_000) + " timed out";
  assert.deepEqual(normalizeFailure(raw), { code: "timeout", retryable: true });
});

// 目的: null・undefined・Symbol・NaN の失敗原因を例外なく unknown とすること
test("null・undefined・Symbol・NaN は unknown になる", () => {
  for (const raw of [null, undefined, Symbol("s"), NaN]) {
    assert.deepEqual(normalizeFailure(raw), { code: "unknown", retryable: true });
  }
});

// 目的: 文字列の "403" は HTTP ステータスとして扱わず、循環参照のオブジェクトでも例外なく unknown とすること
test("文字列の status 403 と循環参照の失敗オブジェクトは unknown", () => {
  assert.deepEqual(normalizeFailure({ status: "403" }), { code: "unknown", retryable: true });
  const raw = { name: 1 };
  raw.self = raw;
  assert.deepEqual(normalizeFailure(raw), { code: "unknown", retryable: true });
});
