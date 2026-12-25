import assert from "node:assert/strict";
import test from "node:test";

import { planDatasetLayout } from "../dataset-layout.mjs";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: 循環参照のレコードを渡しても例外を投げず、ok:false を返すこと
test("循環参照のレコードは例外なく ok:false になる", () => {
  const result = planDatasetLayout({ name: "ds", version: 1, records: [makeCircular()] });
  assert.equal(result.ok, false);
});

// 目的: BigInt を含むレコードでも例外を投げず、ok:false を返すこと
test("BigInt を含むレコードは例外なく ok:false になる", () => {
  const result = planDatasetLayout({ name: "ds", version: 1, records: [{ n: 1n }] });
  assert.equal(result.ok, false);
});

// 目的: undefined のレコードで本体が「undefined」という不正な JSONL 行にならないこと
test("undefined のレコードは不正な JSONL 行を作らない", () => {
  const result = planDatasetLayout({ name: "ds", version: 1, records: [undefined] });
  if (!result.ok) {
    assert.equal(result.ok, false);
    return;
  }
  const body = result.files.find((f) => f.kind === "body").content;
  for (const line of body.split("\n").filter((l) => l !== "")) {
    assert.doesNotThrow(() => JSON.parse(line), line);
  }
});

// 目的: 10万件のレコードでも例外なく、JSONL の行数がレコード数と一致すること
test("10万件のレコードは JSONL の行数が一致する", () => {
  const records = Array.from({ length: 100_000 }, (_, i) => ({ i }));
  const result = planDatasetLayout({ name: "big", version: 1, records });
  assert.equal(result.ok, true);
  const body = result.files.find((f) => f.kind === "body").content;
  assert.equal(body.split("\n").length - 1, 100_000);
});

// 目的: 名前の末尾に改行を付けた値が invalid_name になること（$ が改行の前で一致しないこと）
test("末尾改行を含む名前は invalid_name になる", () => {
  assert.deepEqual(planDatasetLayout({ name: "abc\n", version: 1 }), { ok: false, reason: "invalid_name" });
});

// 目的: 版の境界値（0・負数・小数・NaN・Infinity・文字列・null）が invalid_version になること
test("版の境界値は invalid_version になる", () => {
  for (const version of [0, -1, 1.5, NaN, Infinity, "1", null]) {
    assert.deepEqual(
      planDatasetLayout({ name: "ds", version }),
      { ok: false, reason: "invalid_version" },
      String(version),
    );
  }
});

// 目的: 引数を省略した場合は例外なく invalid_name を返し、null を渡した場合も例外を投げないこと
test("引数なしと null の引数で例外を投げない", () => {
  assert.deepEqual(planDatasetLayout(), { ok: false, reason: "invalid_name" });
  assert.doesNotThrow(() => planDatasetLayout(null));
});

// 目的: sourceUrls に文字列以外が混じる、または文字列を渡した場合に invalid_source_urls になること
test("sourceUrls の非文字列・非配列は invalid_source_urls になる", () => {
  for (const sourceUrls of [["https://example.com", 1], "https://example.com"]) {
    assert.deepEqual(
      planDatasetLayout({ name: "ds", version: 1, sourceUrls }),
      { ok: false, reason: "invalid_source_urls" },
    );
  }
});
