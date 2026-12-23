import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const shimUrl = new URL("../../../components/_shared/worker-shim.mjs", import.meta.url).href;
const detectUrl = new URL("../../../components/exact-duplicate-filter/exact-duplicate.mjs", import.meta.url).href;
const b64 = (text) => Buffer.from(text).toString("base64");

// 実行に時間のかかる重複検出部品を一時ディレクトリに作る（監視が実行中の worker を測れるようにする）
async function makeSlowComponent() {
  const dir = await mkdtemp(join(tmpdir(), "slow-dedupe-"));
  const manifest = JSON.parse(await readFile(join(componentDir, "manifest.json"), "utf8"));
  manifest.id = "test.slow-duplicate-filter";
  manifest.runtime = { ...manifest.runtime, command: "node", args: ["worker.mjs"] };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  await writeFile(
    join(dir, "worker.mjs"),
    `import { serveComponent } from ${JSON.stringify(shimUrl)};
import { detectExactDuplicates } from ${JSON.stringify(detectUrl)};
serveComponent({
  detect: async (inputs) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    const items = inputs.items.map((item) => ({ ...item, bytes: Buffer.from(item.bytes, "base64") }));
    const result = detectExactDuplicates(items);
    return result.ok === false ? result : { result };
  }
});
`
  );
  return { dir, implementation: manifest.id, contract: manifest.contracts[0].id, version: manifest.version };
}

// stage を持つ1ノードのフロー
function flow({ implementation, contract, version }, stage) {
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "memory-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: [{ id: "a", bytes: b64("same") }, { id: "b", bytes: b64("same") }]
      }
    },
    components: {
      dedupe: { implementation, contract, config: {}, implementation_version: version }
    },
    nodes: [
      {
        id: "n1",
        component: "dedupe",
        operation: "detect",
        inputs: { items: { $ref: "flow.inputs.items" } },
        ...(stage === undefined ? {} : { stage })
      }
    ],
    execution: { max_parallel_nodes: 1, timeout_ms: 10000, on_node_failure: "continue_independent" },
    outputs: { r1: { $ref: "nodes.n1.outputs.result" } }
  };
}

// 監視のタイマーが残っていないことを、実行中の setInterval の数で確かめる
function activeIntervals() {
  return process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
}

test("stage_memory 未指定なら従来どおり成功する", async () => {
  const slow = await makeSlowComponent();
  try {
    const result = await runFlow(flow(slow, "fetch"), {
      manifest_paths: [slow.dir],
      run_id: "m-none"
    });
    assert.equal(result.ok, true, JSON.stringify(result));
  } finally {
    // Windows では子プロセスがディレクトリを掴むため EBUSY になる。再試行して回避する
    await rm(slow.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test("上限 1 バイトの段は Linux では stage_memory_exceeded で failed になる", { skip: process.platform !== "linux" }, async () => {
  const slow = await makeSlowComponent();
  const before = activeIntervals();
  try {
    const result = await runFlow(flow(slow, "fetch"), {
      manifest_paths: [slow.dir],
      run_id: "m-exceeded",
      stage_memory: { limits: [{ stage: "fetch", max_memory_bytes: 1 }], interval_ms: 20 }
    });
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.equal(result.stage, "execute");
    assert.match(result.reason, /stage_memory_exceeded: stage fetch/);
    assert.equal(result.snapshot.nodes.n1.status, "failed");
    // 実行後に監視のタイマーが残っていない
    assert.ok(activeIntervals() <= before, "監視のタイマーが残っている");
  } finally {
    await rm(slow.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test("上限が十分大きければ成功する", async () => {
  const slow = await makeSlowComponent();
  try {
    const result = await runFlow(flow(slow, "fetch"), {
      manifest_paths: [slow.dir],
      run_id: "m-wide",
      stage_memory: { limits: [{ stage: "fetch", max_memory_bytes: 1024 ** 4 }], interval_ms: 20 }
    });
    assert.equal(result.ok, true, JSON.stringify(result));
  } finally {
    await rm(slow.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test("不正な監視設定は plan で失敗する", async () => {
  const result = await runFlow(flow({
    implementation: "open-scraping.exact-duplicate-filter",
    contract: "open-scraping.exact-duplicate-filter/v1",
    version: "0.1.0"
  }, "fetch"), {
    manifest_paths: [componentDir],
    run_id: "m-bad",
    stage_memory: { limits: [{ stage: "fetch", max_memory_bytes: 1 }], interval_ms: 1 }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "plan");
});
