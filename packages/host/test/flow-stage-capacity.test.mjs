import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const b64 = (text) => Buffer.from(text).toString("base64");

// 待機の予約を記録するだけの時計。fire() で予約済みの待機を時間切れにする
function recordingClock() {
  const timers = [];
  return {
    timers,
    setTimer(fn) {
      const entry = { fn, cancelled: false };
      timers.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    fire() {
      for (const t of timers) if (!t.cancelled) t.fn();
    }
  };
}

// 独立した2ノードのフロー。各ノードの stage を差し替えられる
function flow({ stageA, stageB } = {}) {
  const node = (id, stage) => ({
    id,
    component: "dedupe",
    operation: "detect",
    inputs: { items: { $ref: "flow.inputs.items" } },
    ...(stage === undefined ? {} : { stage })
  });
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "stage-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: [{ id: "a", bytes: b64("same") }, { id: "b", bytes: b64("same") }]
      }
    },
    components: {
      dedupe: {
        implementation: "open-scraping.exact-duplicate-filter",
        contract: "open-scraping.exact-duplicate-filter/v1",
        config: {},
        implementation_version: "0.1.0"
      }
    },
    nodes: [node("n1", stageA), node("n2", stageB)],
    execution: { max_parallel_nodes: 2, timeout_ms: 10000, on_node_failure: "continue_independent" },
    outputs: {
      r1: { $ref: "nodes.n1.outputs.result" },
      r2: { $ref: "nodes.n2.outputs.result" }
    }
  };
}

const setting = (capacity, wait_timeout_ms = 1000) => ({
  capacity,
  max_memory_bytes: 1024 * 1024,
  wait_timeout_ms
});

test("同じ段の2ノードは capacity 1 で直列になる（2つ目が待機する）", async () => {
  const clock = recordingClock();
  const result = await runFlow(flow({ stageA: "fetch", stageB: "fetch" }), {
    manifest_paths: [componentDir],
    run_id: "s-serial",
    stage_capacity: { fetch: setting(1) },
    stage_wait_clock: clock
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(clock.timers.length, 1);
});

test("capacity 2 なら待機は起きない", async () => {
  const clock = recordingClock();
  const result = await runFlow(flow({ stageA: "fetch", stageB: "fetch" }), {
    manifest_paths: [componentDir],
    run_id: "s-wide",
    stage_capacity: { fetch: setting(2) },
    stage_wait_clock: clock
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(clock.timers.length, 0);
});

test("stage の無いノードは影響を受けない", async () => {
  const clock = recordingClock();
  const result = await runFlow(flow(), {
    manifest_paths: [componentDir],
    run_id: "s-nostage",
    stage_capacity: { fetch: setting(1) },
    stage_wait_clock: clock
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(clock.timers.length, 0);
});

test("stage_capacity 未指定なら stage があっても従来どおり", async () => {
  const result = await runFlow(flow({ stageA: "fetch", stageB: "fetch" }), {
    manifest_paths: [componentDir],
    run_id: "s-none"
  });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("待ち時間切れのノードは failed になり reason は stage_capacity_timeout", async () => {
  const clock = recordingClock();
  const result = await runFlow(flow({ stageA: "fetch", stageB: "fetch" }), {
    manifest_paths: [componentDir],
    run_id: "s-timeout",
    stage_capacity: { fetch: setting(1) },
    stage_wait_clock: clock,
    // 先行ノードの実行中（何か事象が出た時点）で待機を時間切れにする
    on_event: () => clock.fire()
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.match(result.reason, /stage_capacity_timeout/);
  assert.equal(result.snapshot.nodes.n2.status, "failed");
});

test("不正な段設定は plan で失敗する", async () => {
  const result = await runFlow(flow({ stageA: "fetch" }), {
    manifest_paths: [componentDir],
    run_id: "s-bad",
    stage_capacity: { fetch: setting(0) }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "plan");
});
