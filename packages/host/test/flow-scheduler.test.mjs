import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { SharedScheduler } from "@open-scraping/core";
import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const failingDir = fileURLToPath(new URL("./fixtures/failing-component", import.meta.url));
const b64 = (text) => Buffer.from(text).toString("base64");

// 実時間に依存しない固定時計（min_start_interval_ms=0 のためタイマーは使われない）
function fakeClock() {
  return {
    monotonic_now_ms: () => 0,
    wall_now_ms: () => 0,
    set_timer: () => 0,
    clear_timer: () => {}
  };
}

// 取得と解放の順序を記録するスケジューラを作る
function recordingScheduler(maxInFlight = 1) {
  const log = [];
  const scheduler = new SharedScheduler({ clock: fakeClock() });
  scheduler.set_policy("site", { min_start_interval_ms: 0, max_in_flight: maxInFlight });
  const acquire = scheduler.acquire.bind(scheduler);
  scheduler.acquire = async (request) => {
    const lease = await acquire(request);
    log.push(`grant:${request.request_id}`);
    const release = lease.release.bind(lease);
    lease.release = () => {
      log.push(`release:${request.request_id}`);
      release();
    };
    return lease;
  };
  return { scheduler, log };
}

// 独立した2ノードのフロー。各ノードの resource_keys と入力値を差し替えられる
function flow({ keysA, keysB, value, implementation } = {}) {
  const node = (id, keys) => ({
    id,
    component: "dedupe",
    operation: "detect",
    inputs: { items: { $ref: "flow.inputs.items" } },
    ...(keys === undefined ? {} : { resource_keys: keys })
  });
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "sched-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: value ?? [{ id: "a", bytes: b64("same") }, { id: "b", bytes: b64("same") }]
      }
    },
    components: {
      dedupe: {
        implementation: implementation ?? "open-scraping.exact-duplicate-filter",
        contract: `${implementation ?? "open-scraping.exact-duplicate-filter"}/v1`,
        config: {},
        implementation_version: "0.1.0"
      }
    },
    nodes: [node("n1", keysA), node("n2", keysB)],
    execution: { max_parallel_nodes: 2, timeout_ms: 10000, on_node_failure: "continue_independent" },
    outputs: {
      r1: { $ref: "nodes.n1.outputs.result" },
      r2: { $ref: "nodes.n2.outputs.result" }
    }
  };
}

test("同じ resource key の2ノードは同時数1で直列になる", async () => {
  const { scheduler, log } = recordingScheduler(1);
  const result = await runFlow(flow({ keysA: ["site"], keysB: ["site"] }), {
    manifest_paths: [componentDir],
    run_id: "r-serial",
    scheduler
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(log.length, 4);
  assert.match(log[0], /^grant:/);
  assert.match(log[1], /^release:/);
  assert.match(log[2], /^grant:/);
  assert.match(log[3], /^release:/);
  assert.equal(scheduler.snapshot().resources.site.in_flight, 0);
});

test("resource_keys の無いノードはスケジューラの影響を受けない", async () => {
  const { scheduler, log } = recordingScheduler(1);
  const result = await runFlow(flow({ keysA: ["site"] }), {
    manifest_paths: [componentDir],
    run_id: "r-mixed",
    scheduler
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(log, ["grant:r-mixed:n1", "release:r-mixed:n1"]);
});

test("scheduler を渡さなければ resource_keys があっても従来どおり動く", async () => {
  const result = await runFlow(flow({ keysA: ["unconfigured"], keysB: ["unconfigured"] }), {
    manifest_paths: [componentDir],
    run_id: "r-none"
  });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("acquire が拒否されたノードは failed になり stage は execute", async () => {
  const { scheduler } = recordingScheduler(1);
  const result = await runFlow(flow({ keysA: ["not-configured"] }), {
    manifest_paths: [componentDir],
    run_id: "r-reject",
    scheduler
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.equal(result.snapshot.nodes.n1.status, "failed");
});

test("実行に失敗したノードでもリースは解放される", async () => {
  const { scheduler, log } = recordingScheduler(1);
  const result = await runFlow(flow({ keysA: ["site"], keysB: ["site"], implementation: "test.failing-component" }), {
    manifest_paths: [failingDir],
    run_id: "r-fail",
    scheduler
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.equal(log.filter((entry) => entry.startsWith("grant:")).length, 2);
  assert.equal(log.filter((entry) => entry.startsWith("release:")).length, 2);
  assert.equal(scheduler.snapshot().resources.site.in_flight, 0);
});
