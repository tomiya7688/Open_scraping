import test from "node:test";
import assert from "node:assert/strict";
import * as core from "../dist/index.js";

test("index: createSharedBudget を公開 API から呼べ、reserve と release が残量を正しく扱う", () => {
  assert.equal(typeof core.createSharedBudget, "function");
  const budget = core.createSharedBudget(3);
  assert.deepEqual(budget.reserve(2), { ok: true, remaining: 1 });
  assert.deepEqual(budget.reserve(2), { ok: false, reason: "exhausted", remaining: 1 });
  assert.equal(budget.release(1), 2);
  assert.equal(budget.remaining(), 2);
});

test("index: selectRoute を公開 API から呼べ、priority 最小の経路を選ぶ", () => {
  assert.equal(typeof core.selectRoute, "function");
  const routes = [
    { id: "http", capabilities: ["fetch"], priority: 1, enabled: true },
    { id: "browser", capabilities: ["fetch", "render"], priority: 2, enabled: true },
  ];
  assert.deepEqual(core.selectRoute(routes, ["fetch"]), { ok: true, route: "http", fallbacks: ["browser"] });
});

test("index: recordFailure を公開 API から呼べ、失敗記録を state.failures に追加する", () => {
  assert.equal(typeof core.recordFailure, "function");
  const state = {
    routes: [{ id: "http", capabilities: ["fetch"], priority: 1, enabled: true }],
    failures: [],
  };
  const next = core.recordFailure(state, "http", "timeout");
  assert.deepEqual(next.failures, [{ routeId: "http", reason: "timeout" }]);
});
