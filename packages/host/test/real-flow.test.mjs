import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/real-dedupe-flow.json", import.meta.url)
);

// 実際の内製部品を使う例のフロー定義を読み込む
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("docs/examples の実部品フローが実際に succeeded になる", async () => {
  const flow = await loadFlow();
  assert.equal(flow.example_only, undefined, "実部品の例は example_only にしない");
  const result = await runFlow(flow, { manifest_paths: [componentDir], run_id: "real-dedupe-ok" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.ok(result.snapshot.outputs.result);
});
