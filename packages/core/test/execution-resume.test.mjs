import assert from "node:assert/strict";
import test from "node:test";

import { createFlowRun, ExecutionJournal } from "../dist/index.js";

function flow() {
  const node = (id, ref) => ({
    id, component: "c", operation: id, inputs: { value: { $ref: ref } }
  });
  return {
    schema_version: "0.3", kind: "flow", id: "resume",
    inputs: { value: { type: "example.text/v1", value: "x" } },
    components: { c: { implementation: "example.a", implementation_version: "1.0.0", contract: "example.a/v1", config: {} } },
    nodes: [
      node("a", "flow.inputs.value"),
      node("b", "nodes.a.outputs.value"),
      node("c", "nodes.b.outputs.value")
    ],
    execution: { max_parallel_nodes: 1, timeout_ms: 10000, on_node_failure: "stop" },
    outputs: { value: { $ref: "nodes.c.outputs.value" } }
  };
}

function invoker(failOn) {
  return {
    requests: [],
    async invoke(request) {
      this.requests.push(request);
      const bad = request.node_id === failOn;
      return {
        schema_version: "0.1", kind: "operation-result",
        operation_id: request.operation_id,
        status: bad ? "failed" : "succeeded",
        outputs: { value: `${request.inputs.value}+${request.node_id}` },
        ...(bad ? { error: { code: "X", message: "x", retryable: true } } : {})
      };
    },
    async cancel() {}
  };
}

test("journal records events and resume skips completed nodes", async () => {
  const journal = new ExecutionJournal();
  const first = invoker("b");
  const r1 = createFlowRun(flow(), first, { run_id: "r", journal });
  const s1 = await r1.value.start();
  assert.notEqual(s1.status, "succeeded");
  assert.deepEqual(first.requests.map((q) => q.node_id), ["a", "b"]);
  assert.deepEqual(
    journal.snapshot().map((e) => `${e.kind}:${e.node_id}`),
    ["started:a", "completed:a", "started:b", "failed:b"]
  );

  const second = invoker();
  const r2 = createFlowRun(flow(), second, { run_id: "r", journal });
  const s2 = await r2.value.start();
  assert.equal(s2.status, "succeeded");
  assert.deepEqual(second.requests.map((q) => q.node_id), ["b", "c"]);
  assert.equal(second.requests[0].inputs.value, "x+a");
  assert.equal(s2.outputs.value, "x+a+b+c");
});

test("resume with a started-only (interrupted) node reruns it", async () => {
  const journal = new ExecutionJournal();
  journal.append("started", "a");
  journal.append("completed", "a", { value: "x+a" });
  journal.append("started", "b");
  const inv = invoker();
  const run = createFlowRun(flow(), inv, { run_id: "r", journal });
  const snap = await run.value.start();
  assert.equal(snap.status, "succeeded");
  assert.deepEqual(inv.requests.map((q) => q.node_id), ["b", "c"]);
});

test("inconsistent journal is rejected with an exception", () => {
  const journal = new ExecutionJournal();
  journal.append("started", "zzz");
  assert.throws(
    () => createFlowRun(flow(), invoker(), { run_id: "r", journal }),
    /Inconsistent execution journal/
  );
});
