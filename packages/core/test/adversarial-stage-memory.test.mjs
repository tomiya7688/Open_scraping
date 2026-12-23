import test from "node:test";
import assert from "node:assert/strict";
import { evaluateStageMemory } from "../dist/index.js";

const MIB = 1024 * 1024;

/*
{
  "責務": "入力配列のスナップショット（深いコピー）を取る",
  "処理": "structuredClone で値を複製し、呼び出し後の比較に使う",
  "引数": "value: 複製する配列やオブジェクト",
  "戻り値": "複製された新しい値",
  "補足": "テスト専用。元の値は変更しない"
}
*/
function snapshot(value) {
  return structuredClone(value);
}

/*
{
  "責務": "件数の多い測定値と上限の配列を作る",
  "処理": "段名 stage-0 から stage-(n-1) までを作り、測定値は上限より小さい値にする",
  "引数": "n: 作る件数",
  "戻り値": "{ samples, limits } の組"
}
*/
function buildLarge(n) {
  const samples = [];
  const limits = [];
  for (let i = 0; i < n; i++) {
    samples.push({ stage: `stage-${i}`, rss_bytes: i });
    limits.push({ stage: `stage-${i}`, max_memory_bytes: i + 1 });
  }
  return { samples, limits };
}

// 異常な数値（NaN・Infinity・-Infinity）は rss_bytes と max_memory_bytes のどちらでも TypeError で止まること
test("NaN と Infinity は TypeError で止まる", () => {
  const bad = [NaN, Infinity, -Infinity];
  for (const v of bad) {
    assert.throws(
      () => evaluateStageMemory([{ stage: "Store", rss_bytes: v }], [{ stage: "Store", max_memory_bytes: MIB }]),
      TypeError,
    );
    assert.throws(
      () => evaluateStageMemory([{ stage: "Store", rss_bytes: MIB }], [{ stage: "Store", max_memory_bytes: v }]),
      TypeError,
    );
  }
});

// -0 は 0 と同じ扱いになり、誤って超過にならないこと
test("-0 は 0 と同じ扱いで超過にしない", () => {
  const r = evaluateStageMemory(
    [{ stage: "Store", rss_bytes: -0 }],
    [{ stage: "Store", max_memory_bytes: 0 }],
  );
  assert.deepEqual(r, { ok: true });

  const r2 = evaluateStageMemory(
    [{ stage: "Store", rss_bytes: 1 }],
    [{ stage: "Store", max_memory_bytes: -0 }],
  );
  assert.equal(r2.ok, false);
  assert.equal(r2.exceeded[0].rss_bytes, 1);
});

// Number.MAX_SAFE_INTEGER 近辺の大きな数を正しく比較できること
test("Number.MAX_SAFE_INTEGER 近辺の値を正しく比較する", () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(
    evaluateStageMemory([{ stage: "Store", rss_bytes: max }], [{ stage: "Store", max_memory_bytes: max }]),
    { ok: true },
  );
  const r = evaluateStageMemory(
    [{ stage: "Store", rss_bytes: max }],
    [{ stage: "Store", max_memory_bytes: max - 1 }],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: "Store", rss_bytes: max, max_memory_bytes: max - 1 }],
  });
});

// 数値でない型（文字列・null・undefined・真偽値・オブジェクト）は TypeError で止まること
test("非数の型は TypeError で止まる", () => {
  const bad = ["1", null, undefined, true, {}, [1]];
  for (const v of bad) {
    assert.throws(
      () => evaluateStageMemory([{ stage: "Store", rss_bytes: v }], [{ stage: "Store", max_memory_bytes: MIB }]),
      TypeError,
    );
    assert.throws(
      () => evaluateStageMemory([{ stage: "Store", rss_bytes: MIB }], [{ stage: "Store", max_memory_bytes: v }]),
      TypeError,
    );
  }
});

// 段名に __proto__ を使っても、結果が正しく、Object.prototype を汚さないこと
test("段名 __proto__ は結果が正しく、プロトタイプを汚さない", () => {
  const r = evaluateStageMemory(
    [{ stage: "__proto__", rss_bytes: 5 }],
    [{ stage: "__proto__", max_memory_bytes: 3 }],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: "__proto__", rss_bytes: 5, max_memory_bytes: 3 }],
  });
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  assert.equal({}.rss_bytes, undefined);
  assert.equal({}.max_memory_bytes, undefined);
});

// 段名に constructor を使っても、結果が正しいこと
test("段名 constructor は結果が正しい", () => {
  const r = evaluateStageMemory(
    [{ stage: "constructor", rss_bytes: 5 }],
    [{ stage: "constructor", max_memory_bytes: 3 }],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: "constructor", rss_bytes: 5, max_memory_bytes: 3 }],
  });
});

// 空白だけの段名は空でない文字列として扱われ、結果が正しいこと
test("空白だけの段名は空でない段名として判定する", () => {
  const r = evaluateStageMemory(
    [{ stage: "   ", rss_bytes: 5 }],
    [{ stage: "   ", max_memory_bytes: 3 }],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: "   ", rss_bytes: 5, max_memory_bytes: 3 }],
  });
});

// 長さ10000の段名でも正しく判定できること
test("長さ10000の段名でも正しく判定する", () => {
  const name = "s".repeat(10000);
  const r = evaluateStageMemory(
    [{ stage: name, rss_bytes: 5 }],
    [{ stage: name, max_memory_bytes: 3 }],
  );
  assert.deepEqual(r, {
    ok: false,
    exceeded: [{ stage: name, rss_bytes: 5, max_memory_bytes: 3 }],
  });
});

// 10000件の samples と 10000件の limits を1秒以内に判定できること（超過なし）
test("10000件ずつでも1秒以内に完了する（超過なし）", () => {
  const { samples, limits } = buildLarge(10000);
  const start = performance.now();
  const r = evaluateStageMemory(samples, limits);
  const elapsed = performance.now() - start;
  assert.deepEqual(r, { ok: true });
  assert.ok(elapsed < 1000, `経過 ${elapsed}ms が1秒を超えました`);
});

// 10000件ずつで全段が超過する場合も、1秒以内に limits の順で結果を返すこと
test("10000件ずつで全段超過しても1秒以内に limits の順で返す", () => {
  const { samples, limits } = buildLarge(10000);
  const bigLimits = limits.map((l) => ({ stage: l.stage, max_memory_bytes: 0 }));
  const start = performance.now();
  const r = evaluateStageMemory(samples, bigLimits);
  const elapsed = performance.now() - start;
  assert.equal(r.ok, false);
  assert.equal(r.exceeded.length, 9999);
  assert.equal(r.exceeded[0].stage, "stage-1");
  assert.equal(r.exceeded[9998].stage, "stage-9999");
  assert.ok(elapsed < 1000, `経過 ${elapsed}ms が1秒を超えました`);
});

// 入力の samples と limits を書き換えないこと（呼び出し前後で比較する）
test("入力の配列とオブジェクトを書き換えない", () => {
  const samples = [
    { stage: "Discovery", rss_bytes: MIB },
    { stage: "Store", rss_bytes: 3 * MIB },
  ];
  const limits = [
    { stage: "Discovery", max_memory_bytes: 2 * MIB },
    { stage: "Store", max_memory_bytes: 2 * MIB },
  ];
  const beforeSamples = snapshot(samples);
  const beforeLimits = snapshot(limits);

  evaluateStageMemory(samples, limits);

  assert.deepEqual(samples, beforeSamples);
  assert.deepEqual(limits, beforeLimits);
});

// 異常な入力で例外になった場合も、入力を書き換えないこと
test("例外になる入力でも入力を書き換えない", () => {
  const samples = [
    { stage: "Store", rss_bytes: MIB },
    { stage: "Store", rss_bytes: 2 * MIB },
  ];
  const limits = [{ stage: "Store", max_memory_bytes: 2 * MIB }];
  const beforeSamples = snapshot(samples);
  const beforeLimits = snapshot(limits);

  assert.throws(() => evaluateStageMemory(samples, limits), RangeError);

  assert.deepEqual(samples, beforeSamples);
  assert.deepEqual(limits, beforeLimits);
});

// 疎配列（穴あき）の要素を黙って読み飛ばさず、TypeError で止まること
test("疎配列の穴は TypeError で止まる", () => {
  const samples = new Array(2);
  samples[1] = { stage: "Store", rss_bytes: MIB };
  assert.throws(
    () => evaluateStageMemory(samples, [{ stage: "Store", max_memory_bytes: 2 * MIB }]),
    TypeError,
  );
});
