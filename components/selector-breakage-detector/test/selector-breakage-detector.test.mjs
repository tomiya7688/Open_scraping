import assert from "node:assert/strict";
import test from "node:test";

import { detectSelectorBreakage } from "../selector-breakage-detector.mjs";

// 目的: 同じ tag・classes・path の候補があれば matched になり、候補の index と score が返ること
test("完全一致の候補がある指紋は matched になる", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: ["price"], path: ["body", "div"] }],
    candidates: [
      { tag: "p", classes: ["note"], path: ["body", "p"] },
      { tag: "div", classes: ["price"], path: ["body", "div"] }
    ]
  });
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.results, [
    { index: 0, status: "matched", candidate_index: 1, score: 1 }
  ]);
  assert.deepEqual(outcome.broken, []);
});

// 目的: 一致する候補が無い指紋は broken になり、broken の一覧にその index が入ること
test("一致する候補が無い指紋は broken になる", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [
      { tag: "div", classes: ["price"], path: ["body", "div"] },
      { tag: "h2", classes: ["title"], path: ["body", "h2"] }
    ],
    candidates: [{ tag: "div", classes: ["price"], path: ["body", "div"] }]
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.results[0].status, "matched");
  assert.equal(outcome.results[1].status, "broken");
  assert.deepEqual(outcome.broken, [1]);
});

// 目的: 候補が0件なら、すべての指紋が broken で candidate_index が null になること
test("候補が0件なら全部 broken になる", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [
      { tag: "div", classes: ["a"], path: ["body"] },
      { tag: "span", classes: [], path: [] }
    ],
    candidates: []
  });
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.results, [
    { index: 0, status: "broken", candidate_index: null, score: 0 },
    { index: 1, status: "broken", candidate_index: null, score: 0 }
  ]);
  assert.deepEqual(outcome.broken, [0, 1]);
});

// 目的: 閾値ちょうどの類似度は matched になり、わずかに上回ると broken になること
test("閾値ちょうどの類似度は matched、上回ると broken になる", () => {
  // tag が一致し、classes と path が両方とも空でない側と空の側で比べるため類似度は 0.4 になる
  const fingerprints = [{ tag: "div", classes: ["a"], path: ["x"] }];
  const candidates = [{ tag: "div", classes: [], path: [] }];
  const atBoundary = detectSelectorBreakage({ fingerprints, candidates, threshold: 0.4 });
  assert.equal(atBoundary.results[0].score, 0.4);
  assert.equal(atBoundary.results[0].status, "matched");

  const aboveBoundary = detectSelectorBreakage({ fingerprints, candidates, threshold: 0.41 });
  assert.equal(aboveBoundary.results[0].status, "broken");
  assert.deepEqual(aboveBoundary.broken, [0]);
});

// 目的: 既定の閾値 0.6 がちょうど満たされる場合は matched、既定を超える閾値では broken になること
test("既定の閾値 0.6 の境界で判定が切り替わる", () => {
  // tag が違っても classes と path が一致すれば 0.3 + 0.3 = 0.6 になる
  const fingerprints = [{ tag: "div", classes: ["a"], path: ["body", "div"] }];
  const candidates = [{ tag: "span", classes: ["a"], path: ["body", "div"] }];
  const byDefault = detectSelectorBreakage({ fingerprints, candidates });
  assert.equal(byDefault.results[0].score, 0.6);
  assert.equal(byDefault.results[0].status, "matched");

  const stricter = detectSelectorBreakage({ fingerprints, candidates, threshold: 0.61 });
  assert.equal(stricter.results[0].status, "broken");
});

// 目的: 同点の候補が複数あるときは先頭の候補を選ぶこと
test("同点の候補が複数ある場合は先頭の候補を選ぶ", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "a", classes: ["link"], path: ["nav", "a"] }],
    candidates: [
      { tag: "a", classes: ["link"], path: ["nav", "a"] },
      { tag: "a", classes: ["link"], path: ["nav", "a"] }
    ]
  });
  assert.equal(outcome.results[0].candidate_index, 0);
});
