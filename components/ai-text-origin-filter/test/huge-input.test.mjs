import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("../worker.mjs", import.meta.url));

/*
{
  "責務": { "frame": "JSON-RPC メッセージを Content-Length フレームにする" },
  "引数": { "m": "メッセージ" },
  "戻り値": { "frame": "Buffer" }
}
*/
function frame(m) {
  const b = Buffer.from(JSON.stringify(m), "utf8");
  return Buffer.concat([Buffer.from("Content-Length: " + b.length + "\r\n\r\n"), b]);
}

/*
{
  "責務": { "run": "worker に initialize と invoke を送り、2 件の応答を集める" },
  "引数": { "inputs": "assess の入力" },
  "戻り値": { "result": "Promise。応答配列と終了状態" }
}
*/
function run(inputs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [worker]);
    let out = Buffer.alloc(0);
    const msgs = [];
    child.stdout.on("data", (c) => {
      out = Buffer.concat([out, c]);
      for (;;) {
        const s = out.indexOf("\r\n\r\n");
        if (s < 0) return;
        const n = Number(/Content-Length:\s*(\d+)/i.exec(out.subarray(0, s).toString())[1]);
        if (out.length < s + 4 + n) return;
        msgs.push(JSON.parse(out.subarray(s + 4, s + 4 + n).toString()));
        out = out.subarray(s + 4 + n);
        if (msgs.length === 2) { const alive = child.exitCode === null; child.kill(); resolve({ msgs, alive }); }
      }
    });
    child.on("exit", (code) => { if (msgs.length < 2) resolve({ msgs, alive: false, code }); });
    child.stdin.write(frame({ jsonrpc: "2.0", id: 1, method: "component.initialize", params: {
      protocol_version: "1", component_id: "open-scraping.ai-text-origin-filter", implementation_version: "0.1.0" } }));
    child.stdin.write(frame({ jsonrpc: "2.0", id: 2, method: "component.invoke", params: {
      request: { operation_id: "op", operation: "assess", component: "x", inputs } } }));
  });
}

for (const key of ["text", "manual_labels", "source_claims", "detector", "policy"]) {
  test("1MB " + key + " returns a result and the worker stays alive", async () => {
    const { msgs, alive, code } = await run({ [key]: "a".repeat(1024 * 1024) });
    assert.equal(msgs.length, 2, "exit code " + code);
    assert.ok(["failed", "succeeded"].includes(msgs[1].result.status));
    assert.equal(alive, true);
  });
}
