import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);

// 部品名を差し替えられる最小フローを作る
function flow(implementation = "open-scraping.exact-duplicate-filter") {
  const b64 = (text) => Buffer.from(text).toString("base64");
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "dedupe-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: [
          { id: "a", bytes: b64("same") },
          { id: "b", bytes: b64("same") },
          { id: "c", bytes: b64("other") }
        ]
      }
    },
    components: {
      dedupe: {
        implementation,
        contract: "open-scraping.exact-duplicate-filter/v1",
        config: {},
        implementation_version: "0.1.0"
      }
    },
    nodes: [
      { id: "detect", component: "dedupe", operation: "detect", inputs: { items: { $ref: "flow.inputs.items" } } }
    ],
    execution: { max_parallel_nodes: 1, timeout_ms: 10000, on_node_failure: "stop" },
    outputs: { result: { $ref: "nodes.detect.outputs.result" } }
  };
}

test("実際にworkerを起動してフローが成功する", async () => {
  const result = await runFlow(flow(), { manifest_paths: [componentDir], run_id: "run-ok" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.ok(result.snapshot.outputs.result);
});

test("未登録部品は例外でなく ok:false の値で返る", async () => {
  const result = await runFlow(flow("example.missing"), { manifest_paths: [componentDir], run_id: "run-ng" });
  assert.equal(result.ok, false);
  assert.ok(["resolve", "plan"].includes(result.stage));
  assert.ok(result.reason.length > 0);
});

test("存在しない manifest は register 段階の失敗値になる", async () => {
  const result = await runFlow(flow(), { manifest_paths: ["/nonexistent/dir"], run_id: "run-nf" });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "register");
});
