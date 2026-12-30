import test from "node:test";
import assert from "node:assert/strict";
import { recordFailure, selectRoute } from "../dist/acquisition-route.js";

const routes = [
  { id: "http", capabilities: ["fetch"], priority: 1, enabled: true },
  { id: "browser", capabilities: ["fetch", "render"], priority: 2, enabled: true },
  { id: "download", capabilities: ["download"], priority: 3, enabled: true },
];

test("selectRoute: 要求を満たす経路のうち priority が最小のものを選び、残りを priority 順の fallbacks にする", () => {
  const result = selectRoute(routes, ["fetch"]);
  assert.deepEqual(result, { ok: true, route: "http", fallbacks: ["browser"] });
});

test("selectRoute: 無効（enabled false）の経路は候補にしない", () => {
  const disabled = [
    { id: "http", capabilities: ["fetch"], priority: 1, enabled: false },
    { id: "browser", capabilities: ["fetch", "render"], priority: 2, enabled: true },
  ];
  assert.deepEqual(selectRoute(disabled, ["fetch"]), { ok: true, route: "browser", fallbacks: [] });
});

test("selectRoute: priority が同点なら配列の順で選ぶ", () => {
  const tied = [
    { id: "first", capabilities: ["fetch"], priority: 5, enabled: true },
    { id: "second", capabilities: ["fetch"], priority: 5, enabled: true },
  ];
  assert.deepEqual(selectRoute(tied, ["fetch"]), { ok: true, route: "first", fallbacks: ["second"] });
});

test("selectRoute: 必要な capability をすべて含む経路だけを選ぶ", () => {
  assert.deepEqual(selectRoute(routes, ["fetch", "render"]), { ok: true, route: "browser", fallbacks: [] });
});

test("selectRoute: どの経路も満たさない時は no_route と、最も少ない不足分を返す", () => {
  const result = selectRoute(routes, ["fetch", "render", "login"]);
  assert.deepEqual(result, { ok: false, reason: "no_route", missing: ["login"] });
});

test("selectRoute: 不足数が同じ候補が複数あれば priority の小さい方の不足分を返す", () => {
  const sameMissing = [
    { id: "a", capabilities: ["x"], priority: 9, enabled: true },
    { id: "b", capabilities: ["y"], priority: 1, enabled: true },
  ];
  assert.deepEqual(selectRoute(sameMissing, ["z"]), { ok: false, reason: "no_route", missing: ["z"] });
});

test("selectRoute: 有効な経路が無い時は no_route で required 全体を不足として返す", () => {
  const allDisabled = [{ id: "http", capabilities: ["fetch"], priority: 1, enabled: false }];
  assert.deepEqual(selectRoute(allDisabled, ["fetch"]), { ok: false, reason: "no_route", missing: ["fetch"] });
});

test("selectRoute: 不正入力は例外を投げず invalid_input を返す", () => {
  const invalid = { ok: false, reason: "invalid_input" };
  assert.deepEqual(selectRoute(null, ["fetch"]), invalid);
  assert.deepEqual(selectRoute(routes, "fetch"), invalid);
  assert.deepEqual(selectRoute([{ id: "", capabilities: [], priority: 1, enabled: true }], []), invalid);
  assert.deepEqual(selectRoute([{ id: "a", capabilities: [], priority: "1", enabled: true }], []), invalid);
  assert.deepEqual(selectRoute([{ id: "a", capabilities: [], priority: NaN, enabled: true }], []), invalid);
});

test("recordFailure: 元の state を変えず、失敗記録を追加した新しい state を返す", () => {
  const state = { routes: structuredClone(routes), failures: [] };
  const snapshot = structuredClone(state);
  const next = recordFailure(state, "http", "timeout");
  assert.deepEqual(state, snapshot);
  assert.notEqual(next, state);
  assert.deepEqual(next.failures, [{ routeId: "http", reason: "timeout" }]);
  assert.equal(next.routes[0].enabled, true);
});

test("recordFailure: blocked が2回以上になると、その経路を enabled false にする", () => {
  let state = { routes: structuredClone(routes), failures: [] };
  state = recordFailure(state, "http", "blocked");
  assert.equal(state.routes[0].enabled, true);
  state = recordFailure(state, "http", "blocked");
  assert.equal(state.routes[0].enabled, false);
  assert.equal(state.routes[1].enabled, true);
  assert.deepEqual(selectRoute(state.routes, ["fetch"]), { ok: true, route: "browser", fallbacks: [] });
});

test("recordFailure: 不正な reason は TypeError、未知の routeId は RangeError", () => {
  const state = { routes: structuredClone(routes), failures: [] };
  assert.throws(() => recordFailure(state, "http", "unknown"), TypeError);
  assert.throws(() => recordFailure(state, "nope", "timeout"), RangeError);
});
