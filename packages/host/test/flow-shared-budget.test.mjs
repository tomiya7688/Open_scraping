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
    id: "shared-budget-flow",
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
  "責務": "予約と解放の呼び出しを記録しながら共有予算を包む",
  "処理": "createSharedBudget の結果へ reserve/release の呼び出し内容を積む。挙動は包んだ予算と同じ",
  "引数": { "limit": "予算の上限" },
  "戻り値": "{ budget, calls }（calls は { op, amount, ok } の配列）"
}
*/
function recordingBudget(limit) {
  const budget = createSharedBudget(limit);
  const calls = [];
  return {
    budget,
    calls,
    reserve(amount) {
      const result = budget.reserve(amount);
      calls.push({ op: "reserve", amount, ok: result.ok });
      return result;
    },
    release(amount) {
      calls.push({ op: "release", amount });
      return budget.release(amount);
    }
  };
}

test("予算内に収まるノードは全部成功し、実行後に予約が戻る", async () => {
  const shared = recordingBudget(2);
  const result = await runFlow(flow({ count: 2 }), {
    manifest_paths: [componentDir],
    run_id: "sb-ok",
    shared_budget: { budget: shared }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(shared.calls.filter((c) => c.op === "reserve" && c.ok).length, 2);
  assert.equal(shared.calls.filter((c) => c.op === "release").length, 2);
  assert.equal(shared.budget.remaining(), 2);
});

test("予算超過のノードは budget_exhausted で failed になり、他のノードは続く", async () => {
  // 3ノードを同時に走らせ、予算 2 で3つ目だけ確保できないようにする
  const shared = recordingBudget(2);
  const result = await runFlow(flow({ count: 3 }), {
    manifest_paths: [componentDir],
    run_id: "sb-exhausted",
    shared_budget: { budget: shared }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.equal(result.reason, "budget_exhausted");
  const statuses = Object.values(result.snapshot.nodes).map((node) => node.status);
  assert.equal(statuses.filter((status) => status === "succeeded").length, 2, JSON.stringify(statuses));
  assert.equal(statuses.filter((status) => status === "failed").length, 1, JSON.stringify(statuses));
  assert.equal(shared.calls.filter((c) => c.op === "reserve" && !c.ok).length, 1);
  assert.equal(shared.budget.remaining(), 2);
});

test("実行に失敗したノードでも予約は release され、残量は元に戻る", async () => {
  const shared = recordingBudget(1);
  const result = await runFlow(flow({ count: 1, implementation: "test.failing-component" }), {
    manifest_paths: [failingDir],
    run_id: "sb-fail",
    shared_budget: { budget: shared }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  // 失敗の理由は部品の例外であり、予算の不足ではない
  assert.doesNotMatch(result.reason, /budget_exhausted/);
  assert.equal(shared.calls.filter((c) => c.op === "reserve" && c.ok).length, 1);
  assert.equal(shared.calls.filter((c) => c.op === "release" && c.amount === 1).length, 1);
  assert.equal(shared.budget.remaining(), 1);
});

test("costOf が1以上の整数でなければ plan 段階で失敗し、何も予約しない", async () => {
  const shared = recordingBudget(5);
  const result = await runFlow(flow({ count: 2 }), {
    manifest_paths: [componentDir],
    run_id: "sb-bad-cost",
    shared_budget: { budget: shared, costOf: () => 0 }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "plan");
  assert.match(result.reason, /positive integer/);
  assert.equal(shared.calls.length, 0);
});
