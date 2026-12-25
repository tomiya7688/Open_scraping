import assert from "node:assert/strict";
import test from "node:test";

import { allocateEqualShares, makeProfile } from "../search-planner.mjs";

// 目的: total が 0 以上の整数でない（負・小数・文字列・NaN・無限大・null）、sources が空・null・文字列・重複の時は ok:false になること
test("total と sources が不正なら ok:false", () => {
  for (const total of [-1, 1.5, "3", NaN, Infinity, null]) {
    const r = allocateEqualShares({ total, sources: ["a"] });
    assert.equal(r.ok, false, String(total));
  }
  for (const sources of [[], null, "abc", ["a", "a"]]) {
    assert.equal(allocateEqualShares({ total: 5, sources }).ok, false, JSON.stringify(sources));
  }
});

// 目的: weights が長さ違い・文字列・負・小数・null・NaN の時は ok:false になること
test("weights が不正なら ok:false", () => {
  const sources = ["a", "b"];
  for (const weights of [[1], "11", [-1, 2], [1.5, 1], [null, 1], [NaN, 1]]) {
    assert.equal(allocateEqualShares({ total: 5, sources, weights }).ok, false, JSON.stringify(weights));
  }
});

// 目的: 重みの合計が 0 の時、total が 0 なら全件 0 で成功し、0 でなければ失敗すること（境界）
test("重みの合計が 0 の境界", () => {
  const sources = ["a", "b"];
  assert.deepEqual(allocateEqualShares({ total: 0, sources, weights: [0, 0] }), {
    ok: true,
    allocations: [
      { source: "a", count: 0 },
      { source: "b", count: 0 },
    ],
  });
  assert.equal(allocateEqualShares({ total: 5, sources, weights: [0, 0] }).ok, false);
});

// 目的: 余りは重みが正の検索先へ入力順に配り、どの場合も合計が total と一致すること
test("余りの配分と合計の一致", () => {
  const even = allocateEqualShares({ total: 7, sources: ["a", "b", "c"] });
  assert.deepEqual(
    even.allocations.map((x) => x.count),
    [3, 2, 2],
  );
  const zeroWeight = allocateEqualShares({ total: 10, sources: ["a", "b", "c"], weights: [1, 0, 1] });
  assert.deepEqual(
    zeroWeight.allocations.map((x) => x.count),
    [5, 0, 5],
  );
  const weighted = allocateEqualShares({ total: 1000, sources: ["a", "b", "c"], weights: [1, 2, 3] });
  assert.equal(weighted.allocations.reduce((s, x) => s + x.count, 0), 1000);
});

// 目的: 2^53-1 の大きな total や大きな重みでも、配分の合計が total と一致すること（境界の精度）
test("大きな total と大きな重みでも合計が一致する", () => {
  const total = Number.MAX_SAFE_INTEGER;
  const byCount = allocateEqualShares({ total, sources: ["a", "b", "c"] });
  assert.equal(byCount.ok, true);
  assert.equal(byCount.allocations.reduce((s, x) => s + x.count, 0), total);
  const byWeight = allocateEqualShares({
    total,
    sources: ["a", "b"],
    weights: [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  });
  assert.equal(byWeight.ok, true);
  assert.equal(byWeight.allocations.reduce((s, x) => s + x.count, 0), total);
});

// 目的: allocateEqualShares の引数が null の時も例外を投げず、ok:false を返すこと
test("allocateEqualShares の引数が null でも例外なく ok:false", () => {
  assert.equal(allocateEqualShares(null).ok, false);
});

// 目的: makeProfile の name・sources・perSourceLimit が不正なら ok:false。perSourceLimit の 0 は有効で、省略時はキーを作らず、sources は入力のコピーになること
test("makeProfile の検査と境界", () => {
  for (const name of ["", "   ", 123, null]) {
    assert.equal(makeProfile({ name, sources: ["a"] }).ok, false, String(name));
  }
  for (const sources of [[], ["a", "a"], "a", null]) {
    assert.equal(makeProfile({ name: "n", sources }).ok, false, JSON.stringify(sources));
  }
  for (const perSourceLimit of [-1, 1.5, "5", null, NaN]) {
    assert.equal(makeProfile({ name: "n", sources: ["a"], perSourceLimit }).ok, false, String(perSourceLimit));
  }
  const zero = makeProfile({ name: "n", sources: ["a"], perSourceLimit: 0 });
  assert.deepEqual(zero.profile, { name: "n", sources: ["a"], perSourceLimit: 0 });
  assert.equal("perSourceLimit" in makeProfile({ name: "n", sources: ["a"] }).profile, false);
  const sources = ["a"];
  const copied = makeProfile({ name: "n", sources });
  sources.push("b");
  assert.deepEqual(copied.profile.sources, ["a"]);
});

// 目的: makeProfile の引数が null の時も例外を投げず、ok:false を返すこと
test("makeProfile の引数が null でも例外なく ok:false", () => {
  assert.equal(makeProfile(null).ok, false);
});
