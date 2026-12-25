import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";
// core の index は shared-budget を再公開していないため、ビルド済みの実体を直接読む（試験専用）
import { createSharedBudget } from "../../core/dist/shared-budget.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const failingDir = fileURLToPath(new URL("./fixtures/failing-component", import.meta.url));
const b64 = (text) => Buffer.from(text).toString("base64");

/*
{
  "責務": "並列に実行できる独立した n 個のノードのフローを作る",
  "処理": "各ノードは同じ部品の detect を呼ぶ。max_parallel_nodes を n にして同時に走らせる",
  "引数": { "count": "ノード数", "implementation": "部品の実装ID（省略時は重複検出部品）" },
  "戻り値": "フロー定義（FlowConfig）",
  "補足": "on_node_failure は continue_independent にし、一部が失敗しても他のノードを続ける"
}
*/
function flow({ count, implementation = "open-scraping.exact-duplicate-filter" }) {
  const ids = Array.from({ length: count }, (_, index) => `n${index + 1}`);
  const outputs = Object.fromEntries(ids.map((id) => [id, { $ref: `nodes.${id}.outputs.result` }]));
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "adversarial-shared-budget-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: [{ id: "a", bytes: b64("same") }, { id: "b", bytes: b64("same") }]
      }
    },
    components: {
      dedupe: {
        implementation,
        contract: `${implementation}/v1`,
        config: {},
        implementation_version: "0.1.0"
      }
    },
    nodes: ids.map((id) => ({
      id,
      component: "dedupe",
      operation: "detect",
      inputs: { items: { $ref: "flow.inputs.items" } }
    })),
    execution: { max_parallel_nodes: count, timeout_ms: 10000, on_node_failure: "continue_independent" },
    outputs
  };
}

/*
{
  "責務": "予約と解放の呼び出しを記録し、同時に確保中の数を数えながら共有予算を包む",
  "処理": "createSharedBudget の結果へ reserve/release の呼び出し内容を積む。成功した reserve で確保中の数を増やし、release で減らす。確保中の最大値を peak に残す。挙動は包んだ予算と同じ",
  "引数": { "limit": "予算の上限（1以上の整数）" },
  "戻り値": "{ budget, calls, peak }（calls は { op, amount, ok } の配列、peak は確保中の数の最大値を返す getter）",
  "補足": "invoker は reserve の直後に部品を実行し、終了後に release する。確保中の数は同時に走っているノード数とみなせる"
}
*/
function recordingBudget(limit) {
  const budget = createSharedBudget(limit);
  const calls = [];
  let outstanding = 0;
  let peak = 0;
  return {
    budget,
    calls,
    get peak() {
      return peak;
    },
    reserve(amount) {
      const result = budget.reserve(amount);
      calls.push({ op: "reserve", amount, ok: result.ok });
      if (result.ok) {
        outstanding += 1;
        peak = Math.max(peak, outstanding);
      }
      return result;
    },
    release(amount) {
      calls.push({ op: "release", amount });
      outstanding -= 1;
      return budget.release(amount);
    }
  };
}

/*
{
  "責務": "costOf に不正な値を返させたとき、フローが plan 段階で失敗し例外で止まらないことを確かめる",
  "処理": "costOf の戻り値ごとに runFlow を1回ずつ実行する。結果が ok:false・stage:plan になり、予約が一度も行われないことを確認する",
  "補足": "負数・0・小数・NaN・Infinity を対象とする。Infinity と NaN は Number.isInteger で偽になる"
}
*/
for (const [label, value] of [
  ["負数", -1],
  ["0", 0],
  ["小数", 1.5],
  ["NaN", Number.NaN],
  ["Infinity", Number.POSITIVE_INFINITY]
]) {
  test(`costOf が ${label} を返すと plan 段階で失敗し、予約はしない`, async () => {
    const shared = recordingBudget(5);
    const result = await runFlow(flow({ count: 2 }), {
      manifest_paths: [componentDir],
      run_id: `adv-sb-cost-${label}`,
      shared_budget: { budget: shared, costOf: () => value }
    });
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.equal(result.stage, "plan");
    assert.match(result.reason, /positive integer/);
    assert.equal(shared.calls.length, 0);
    assert.equal(shared.budget.remaining(), 5);
  });
}

/*
{
  "責務": "costOf が例外を投げたとき、フローが plan 段階で失敗し runFlow が例外で止まらないことを確かめる",
  "処理": "costOf が常に例外を投げる設定で runFlow を実行する。結果が ok:false・stage:plan になり、理由に costOf の失敗が含まれ、予約は行われないことを確認する",
  "補足": "runFlow の Promise が reject されないこと自体を検査する（await が例外を投げれば試験は失敗する）"
}
*/
test("costOf が例外を投げると plan 段階で失敗し、runFlow は例外で止まらない", async () => {
  const shared = recordingBudget(5);
  const result = await runFlow(flow({ count: 2 }), {
    manifest_paths: [componentDir],
    run_id: "adv-sb-cost-throw",
    shared_budget: {
      budget: shared,
      costOf: () => {
        throw new Error("cost exploded");
      }
    }
  });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.stage, "plan");
  assert.match(result.reason, /costOf failed/);
  assert.match(result.reason, /cost exploded/);
  assert.equal(shared.calls.length, 0);
  assert.equal(shared.budget.remaining(), 5);
});

/*
{
  "責務": "予算が尽きているとき、全ノードが budget_exhausted で failed になることを確かめる",
  "処理": "上限 1 の予算を先に1つ確保して残量 0 にする（createSharedBudget は 0 を受け付けないため）。3ノードを実行し、全部が failed になり、予約はすべて失敗することを確認する",
  "補足": "実行は行われないため、部品の例外ではなく予算不足で失敗すること（reason が budget_exhausted）を検査する"
}
*/
test("予算が0のとき、全ノードが budget_exhausted で failed になる", async () => {
  const shared = recordingBudget(1);
  assert.equal(shared.reserve(1).ok, true);
  const result = await runFlow(flow({ count: 3 }), {
    manifest_paths: [componentDir],
    run_id: "adv-sb-zero",
    shared_budget: { budget: shared }
  });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.stage, "execute");
  assert.equal(result.reason, "budget_exhausted");
  const statuses = Object.values(result.snapshot.nodes).map((node) => node.status);
  assert.equal(statuses.length, 3, JSON.stringify(statuses));
  assert.equal(statuses.filter((status) => status === "failed").length, 3, JSON.stringify(statuses));
  assert.equal(shared.calls.filter((c) => c.op === "reserve" && !c.ok).length, 3);
  assert.equal(shared.budget.remaining(), 0);
});

/*
{
  "責務": "50ノード・予算3のとき、同時に確保中のノードが3を超えないことを確かめる",
  "処理": "max_parallel_nodes を 50 にして50ノードを同時に投入する。確保中の数の最大値（peak）が3以下であること、予算の残量が負にならないことを確認する",
  "補足": "同時に走る数は予約の数で近似する。予約は実行直前に行われ、実行後に解放されるため、確保中の数は実行中のノード数と一致する"
}
*/
test("50ノード・予算3のとき、同時に走るノードは3を超えない", async () => {
  const shared = recordingBudget(3);
  const result = await runFlow(flow({ count: 50 }), {
    manifest_paths: [componentDir],
    run_id: "adv-sb-concurrency",
    shared_budget: { budget: shared }
  });
  const statuses = Object.values(result.snapshot.nodes).map((node) => node.status);
  assert.equal(statuses.length, 50, JSON.stringify(statuses));
  assert.ok(shared.peak >= 1, "少なくとも1ノードは予約されるはず");
  assert.ok(shared.peak <= 3, `同時の確保数 ${shared.peak} が予算 3 を超えた`);
  assert.ok(shared.budget.remaining() >= 0 && shared.budget.remaining() <= 3);
  // 全ノードの予約と解放は対応している（確保できた数と解放した数が一致する）
  const reserved = shared.calls.filter((c) => c.op === "reserve" && c.ok).length;
  const released = shared.calls.filter((c) => c.op === "release").length;
  assert.equal(released, reserved);
  assert.equal(shared.budget.remaining(), 3);
});

/*
{
  "責務": "予約を取ったまま部品が例外で落ちても、予約が解放され残量が元に戻ることを確かめる",
  "処理": "上限 3 の予算で、常に例外を投げる部品のノードを3つ実行する。3つとも予約・解放が対になり、実行後の残量が 3 に戻ることを確認する",
  "補足": "単一ノードの場合（flow-shared-budget.test.mjs）より多くのノードで、失敗のたびに解放されることを確かめる"
}
*/
test("部品が例外で落ちても予約は解放され、3ノード分の残量が元に戻る", async () => {
  const shared = recordingBudget(3);
  const result = await runFlow(flow({ count: 3, implementation: "test.failing-component" }), {
    manifest_paths: [failingDir],
    run_id: "adv-sb-fail-release",
    shared_budget: { budget: shared }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.doesNotMatch(result.reason, /budget_exhausted/);
  const reserved = shared.calls.filter((c) => c.op === "reserve" && c.ok).length;
  const released = shared.calls.filter((c) => c.op === "release" && c.amount === 1).length;
  assert.equal(reserved, 3);
  assert.equal(released, 3);
  assert.equal(shared.budget.remaining(), 3);
});
