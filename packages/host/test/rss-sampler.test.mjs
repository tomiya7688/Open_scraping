import assert from "node:assert/strict";
import test from "node:test";

import { sampleProcessRss } from "../dist/rss-sampler.js";

/*
{
  "責務": "値が正の安全な整数であることを検証する",
  "処理": "Number.isSafeInteger と 0 より大きいことを assert する",
  "引数": "value: 検証対象の値",
  "戻り値": "なし（不一致なら assert が例外を投げる）"
}
*/
function assertPositiveInteger(value) {
  assert.equal(typeof value, "number");
  assert.ok(Number.isSafeInteger(value) && value > 0, `expected positive integer, got ${value}`);
}

test("自分自身の pid の RSS は、Linux で正の整数を返す（他OSは null または正の整数）", async () => {
  const rss = await sampleProcessRss(process.pid);
  if (process.platform === "linux") {
    assertPositiveInteger(rss);
  } else if (process.platform === "win32") {
    // Windows は powershell の結果次第で取得できない場合があるため null も許容する
    if (rss !== null) {
      assertPositiveInteger(rss);
    }
  } else {
    assert.equal(rss, null);
  }
});

test("pid が 0・負数・小数・NaN の場合は null を返す", async () => {
  assert.equal(await sampleProcessRss(0), null);
  assert.equal(await sampleProcessRss(-1), null);
  assert.equal(await sampleProcessRss(1.5), null);
  assert.equal(await sampleProcessRss(Number.NaN), null);
});

test("存在しない大きな pid は null を返す", async () => {
  assert.equal(await sampleProcessRss(2147483646), null);
});
