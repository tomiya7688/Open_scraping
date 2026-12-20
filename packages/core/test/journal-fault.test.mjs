import assert from "node:assert/strict";
import test from "node:test";

import { createFlowRun, ExecutionJournal, parseJournal, serializeJournal } from "../dist/index.js";

function flow() {
  const node = (id, ref) => ({ id, component: "c", operation: id, inputs: { value: { $ref: ref } } });
  return {
    schema_version: "0.3", kind: "flow", id: "fault",
    inputs: { value: { type: "example.text/v1", value: "x" } },
    components: { c: { implementation: "example.a", implementation_version: "1.0.0", contract: "example.a/v1", config: {} } },
    nodes: [node("a", "flow.inputs.value"), node("b", "nodes.a.outputs.value"), node("c", "nodes.b.outputs.value")],
    execution: { max_parallel_nodes: 1, timeout_ms: 10000, on_node_failure: "stop" },
    outputs: { value: { $ref: "nodes.c.outputs.value" } }
  };
}

// mode: ok / fail / throw / hang(応答無し)
function invoker(failOn, mode = "ok") {
  return {
    requests: [],
    async invoke(request) {
      this.requests.push(request);
      if (request.node_id === failOn) {
        if (mode === "throw") throw new Error("boom");
        if (mode === "hang") return new Promise(() => {});
        if (mode === "fail") {
          return {
            schema_version: "0.1", kind: "operation-result", operation_id: request.operation_id,
            status: "failed", outputs: {}, error: { code: "X", message: "x", retryable: true }
          };
        }
      }
      return {
        schema_version: "0.1", kind: "operation-result", operation_id: request.operation_id,
        status: "succeeded", outputs: { value: `${request.inputs.value}+${request.node_id}` }
      };
    },
    async cancel() {}
  };
}

async function resumeFrom(journal) {
  const inv = invoker();
  const run = createFlowRun(flow(), inv, { run_id: "r", journal });
  const snap = await run.value.start();
  return { inv, snap };
}

for (const mode of ["fail", "throw", "hang"]) {
  test(`resume after invoker ${mode} at b reruns only b and c`, async () => {
    const journal = new ExecutionJournal();
    const run = createFlowRun(flow(), invoker("b", mode), { run_id: "r", journal });
    const p = run.value.start();
    if (mode === "hang") await new Promise((r) => setTimeout(r, 50));
    else await p;
    assert.ok(journal.snapshot().some((e) => e.kind === "completed" && e.node_id === "a"));
    // 永続化を経由して復元する
    const parsed = parseJournal(serializeJournal(journal.snapshot()));
    assert.equal(parsed.ok, true);
    const restored = ExecutionJournal.fromEvents(parsed.events);
    assert.equal(restored.ok, true);
    const { inv, snap } = await resumeFrom(restored.value);
    assert.equal(snap.status, "succeeded");
    assert.deepEqual(inv.requests.map((q) => q.node_id), ["b", "c"]);
    assert.equal(snap.outputs.value, "x+a+b+c");
  });
}

test("truncated last line is dropped and resume reruns the unfinished node", () => {
  const journal = new ExecutionJournal();
  journal.append("started", "a");
  journal.append("completed", "a", { value: "x+a" });
  journal.append("started", "b");
  const text = serializeJournal(journal.snapshot());
  const cut = text.slice(0, text.length - 10);
  const parsed = parseJournal(cut);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.events.length, 2);
  return (async () => {
    const restored = ExecutionJournal.fromEvents(parsed.events);
    const { inv, snap } = await resumeFrom(restored.value);
    assert.equal(snap.status, "succeeded");
    assert.deepEqual(inv.requests.map((q) => q.node_id), ["b", "c"]);
  })();
});

test("parseJournal handles clean, unterminated-valid and corrupt-middle input", () => {
  const j = new ExecutionJournal();
  j.append("started", "a");
  j.append("completed", "a", { value: 1 });
  const text = serializeJournal(j.snapshot());
  assert.deepEqual(parseJournal(text), { ok: true, events: j.snapshot(), truncated: false });
  assert.equal(parseJournal(text.trimEnd()).truncated, false);
  assert.equal(parseJournal("").events.length, 0);
  const lines = text.split("\n");
  const bad = `${lines[0]}\n{broken\n${lines[1]}\n`;
  assert.deepEqual(parseJournal(bad), { ok: false, reason: "corrupt_line", line: 2 });
});
