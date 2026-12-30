import assert from "node:assert/strict";
import test from "node:test";

import { normalizeFailure, planAcquisition } from "../acquisition-router.mjs";

const routes = [
  { id: "api", capabilities: ["json", "fast"], cost: 1 },
  { id: "html", capabilities: ["html"], cost: 3 },
  { id: "browser", capabilities: ["html", "js"], cost: 10 },
  { id: "cache", capabilities: ["html"], cost: 3 }
];

test("要求を満たす経路をcost昇順、同costはid辞書順で並べる", () => {
  const r = planAcquisition({ routes, required: ["html"], failed: [] });
  assert.deepEqual(r, { ok: true, order: ["cache", "html", "browser"] });
});

test("failedの経路はorderから除かれる", () => {
  const r = planAcquisition({ routes, required: ["html"], failed: ["cache"] });
  assert.deepEqual(r, { ok: true, order: ["html", "browser"] });
});

test("要求capabilityを全て満たす経路だけが候補になる", () => {
  const r = planAcquisition({ routes, required: ["html", "js"], failed: [] });
  assert.deepEqual(r, { ok: true, order: ["browser"] });
});

test("要求を満たす経路が無ければno_capable_route", () => {
  const r = planAcquisition({ routes, required: ["pdf"], failed: [] });
  assert.deepEqual(r, { ok: false, reason: "no_capable_route" });
});

test("満たす経路が全て失敗済みならno_capable_route", () => {
  const r = planAcquisition({ routes, required: ["js"], failed: ["browser"] });
  assert.deepEqual(r, { ok: false, reason: "no_capable_route" });
});

test("required が空なら全経路がcost順に並ぶ", () => {
  const r = planAcquisition({ routes, required: [], failed: [] });
  assert.deepEqual(r.order, ["api", "cache", "html", "browser"]);
});

test("入力が配列でなくてもno_capable_routeを返し例外にしない", () => {
  assert.deepEqual(planAcquisition({ routes: null, required: ["html"], failed: [] }), {
    ok: false,
    reason: "no_capable_route"
  });
});

test("不正な経路項目は候補から除外される", () => {
  const bad = [
    { id: "x", capabilities: ["html"], cost: Number.NaN },
    { id: 7, capabilities: ["html"], cost: 1 },
    { id: "y", capabilities: "html", cost: 1 },
    null,
    { id: "z", capabilities: ["html"], cost: 2 }
  ];
  assert.deepEqual(planAcquisition({ routes: bad, required: ["html"], failed: [] }), {
    ok: true,
    order: ["z"]
  });
});

test("HTTP 403と429はblocked", () => {
  assert.deepEqual(normalizeFailure({ status: 403 }), { code: "blocked", retryable: false });
  assert.deepEqual(normalizeFailure(429), { code: "blocked", retryable: false });
});

test("HTTP 404はnot_found", () => {
  assert.deepEqual(normalizeFailure({ statusCode: 404 }), { code: "not_found", retryable: false });
});

test("タイムアウト文字列はtimeoutで再試行可", () => {
  assert.deepEqual(normalizeFailure("Request timeout after 5s"), { code: "timeout", retryable: true });
  assert.deepEqual(normalizeFailure({ code: "ETIMEDOUT" }), { code: "timeout", retryable: true });
});

test("それ以外はunknownで再試行可", () => {
  assert.deepEqual(normalizeFailure("connection reset"), { code: "unknown", retryable: true });
  assert.deepEqual(normalizeFailure(500), { code: "unknown", retryable: true });
  assert.deepEqual(normalizeFailure(undefined), { code: "unknown", retryable: true });
});

test("HTTPステータスはタイムアウト文字列より優先される", () => {
  assert.deepEqual(normalizeFailure({ status: 403, message: "timeout" }), { code: "blocked", retryable: false });
});
