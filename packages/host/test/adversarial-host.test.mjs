import assert from "node:assert/strict";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  ComponentRegistry,
  ComponentWorkerHost
} from "../dist/index.js";

// 敵対的入力の試験。docs/developer/reliability/security-enforcement.md の
// 「6. 実装時の必須反例」と docs/component-host.md の状態・期限の規則を確認する。

const fixturePath = fileURLToPath(
  new URL("./fixtures/mock-worker.mjs", import.meta.url)
);
const fixtureDir = dirname(fixturePath);

// 試験で使う上限の値（ソースの既定値と一致させる）。
const DEFAULT_MAX_FRAME_BYTES = 4 * 1024 * 1024;
const TEST_TIMEOUT_MS = 15000;

function manifest({
  id,
  contract,
  mode,
  bindings = {},
  permissions = []
}) {
  return {
    schema_version: "0.1",
    kind: "component-manifest",
    id,
    version: "1.0.0",
    protocol: {
      name: "open-scraping.component-rpc",
      version: "1"
    },
    contracts: [
      {
        id: contract,
        capabilities: [],
        operations: [
          {
            name: "transform",
            inputs: {
              text: {
                type: "example.text/v1"
              }
            },
            outputs: {
              text: {
                type: "example.text/v1"
              }
            }
          }
        ]
      }
    ],
    settings_schema: { type: "object" },
    bindings,
    permissions,
    cancellation: {
      mode: "worker_terminate",
      grace_ms: 30
    },
    runtime: {
      transport: "stdio-jsonrpc",
      command: process.execPath,
      args: [fixturePath, mode]
    }
  };
}

// 試験用ワーカーのフレーム処理部。`node -e` へ文字列として渡すため自己完結させる。
// 入力 inputs.text に応じて onInvoke が敵対的な応答を返す。
function workerMain(onInvoke) {
  process.stdout.on("error", () => {});

  let buffer = Buffer.alloc(0);
  let expected;

  const io = {
    frame(body) {
      process.stdout.write(
        Buffer.concat([
          Buffer.from(
            "Content-Length: " + body.length + "\r\n\r\n",
            "ascii"
          ),
          body
        ])
      );
    },
    send(message) {
      io.frame(Buffer.from(JSON.stringify(message), "utf8"));
    },
    onResponse: undefined
  };

  function handle(message) {
    if (message.method === undefined) {
      if (io.onResponse) io.onResponse(message);
      return;
    }

    if (message.method === "component.initialize") {
      io.send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocol_version: "1",
          component_id: message.params.component_id,
          implementation_version: message.params.implementation_version
        }
      });
      return;
    }

    if (message.method === "component.invoke") {
      onInvoke(message, io);
    }
  }

  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (true) {
      if (expected === undefined) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;

        const header = buffer.subarray(0, end).toString("ascii");
        buffer = buffer.subarray(end + 4);
        const match = /Content-Length:\s*(\d+)/i.exec(header);
        if (!match) process.exit(2);
        expected = Number(match[1]);
      }

      if (buffer.length < expected) return;

      const body = buffer.subarray(0, expected);
      buffer = buffer.subarray(expected);
      expected = undefined;

      handle(JSON.parse(body.toString("utf8")));
    }
  });
}

// 敵対的ワーカーの振る舞い。inputs.text の値で応答を切り替える。
// truncated-json: 途中で切れたJSON本文を正しいContent-Lengthで送る。
// non-json-bytes: JSONではないバイト列を正しいContent-Lengthで送る。
// declared-oversize: 5MiBを宣言し、本文を送る。
// endless-line: 区切りのない5MiBの1行を送る。
// unknown-host-method: 未知のhostメソッドを呼び、その拒否結果を記録する。
// silent: 何も返さない。
function adversarialWorker(message, io) {
  const request = message.params.request;
  const text = request.inputs.text;

  if (text === "truncated-json") {
    io.frame(Buffer.from('{"jsonrpc":"2.0","id":', "utf8"));
    return;
  }

  if (text === "non-json-bytes") {
    io.frame(Buffer.from([0xff, 0xfe, 0x00, 0x01, 0x7f]));
    return;
  }

  if (text === "declared-oversize") {
    const size = 5 * 1024 * 1024;
    process.stdout.write("Content-Length: " + size + "\r\n\r\n");
    process.stdout.write(Buffer.alloc(size, 0x61));
    return;
  }

  if (text === "endless-line") {
    process.stdout.write(Buffer.alloc(5 * 1024 * 1024, 0x61));
    return;
  }

  if (text === "unknown-host-method") {
    io.onResponse = (response) => {
      if (response.id !== "u1") return;
      io.send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          schema_version: "0.1",
          kind: "operation-result",
          operation_id: request.operation_id,
          status: "succeeded",
          outputs: {
            text:
              response.error !== undefined &&
              /host method/.test(response.error.message ?? "")
                ? "REJECTED"
                : "ACCEPTED"
          }
        }
      });
    };
    io.send({
      jsonrpc: "2.0",
      id: "u1",
      method: "host.delete_run_data",
      params: {}
    });
    return;
  }

  // silent: 応答しない。
}

// 上の2関数を `node -e` で動く文字列にする。
function workerSource() {
  return (
    "(" + workerMain.toString() + ")(" +
    adversarialWorker.toString() + ");"
  );
}

function inlineManifest(id) {
  const base = manifest({
    id,
    contract: `${id}/v1`,
    mode: "inline"
  });
  return {
    ...base,
    runtime: {
      ...base.runtime,
      args: ["-e", workerSource()]
    }
  };
}

function register(registry, componentManifest, localName) {
  const registered = registry.register(componentManifest, {
    kind: "local-package",
    manifest_path: `/virtual/${localName}/manifest.json`,
    package_root: fixtureDir
  });
  assert.equal(
    registered.ok,
    true,
    registered.ok ? "" : JSON.stringify(registered.diagnostics)
  );
  return registered.value;
}

function snapshot(entries) {
  const components = {};

  for (const [localName, registration] of Object.entries(entries)) {
    components[localName] = {
      implementation: registration.manifest.id,
      version: registration.manifest.version,
      contract: registration.manifest.contracts[0].id,
      manifest_sha256: registration.manifest_sha256,
      config: {},
      required_capabilities: [],
      bindings: {}
    };
  }

  return {
    schema_version: "0.1",
    kind: "component-binding-snapshot",
    flow_id: "host-adversarial-test",
    resolved_at: "2026-09-24T00:00:00Z",
    components
  };
}

function request({
  operationId = "op-1",
  runId = "run-1",
  component = "worker",
  operation = "transform",
  text = "hello",
  key = "key-1",
  deadlineAt = "2099-01-01T00:00:00Z"
} = {}) {
  return {
    schema_version: "0.1",
    kind: "operation-request",
    operation_id: operationId,
    run_id: runId,
    node_id: "node",
    component,
    operation,
    inputs: { text },
    idempotency_key: key,
    deadline_at: deadlineAt
  };
}

// 期限内に結果が返らなければ失敗にする。ホストが待ち続けないことを確認する。
async function settleWithin(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label}: no result within ${ms} ms`)),
      ms
    );
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function startInvoker(componentManifest, localName = "worker") {
  const registry = new ComponentRegistry();
  const worker = register(registry, componentManifest, localName);
  const events = [];
  const invoker = new ComponentWorkerHost(registry).createRunInvoker(
    snapshot({ [localName]: worker }),
    {
      run_id: "run-1",
      on_event: (event) => events.push(event)
    }
  );
  return { invoker, events };
}

test(
  "truncated JSON and non-JSON bytes from a worker fail the operation without crashing the host",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    for (const text of ["truncated-json", "non-json-bytes"]) {
      const { invoker } = startInvoker(
        inlineManifest(`example.adversarial-frame-${text}`)
      );

      try {
        const final = await settleWithin(
          invoker.invoke(request({ text, key: text })),
          TEST_TIMEOUT_MS - 2000,
          text
        );

        assert.notEqual(final.status, "succeeded", text);
        assert.ok(
          ["failed", "termination_unknown"].includes(final.status),
          `${text}: status was ${final.status}`
        );
        assert.equal(final.error?.code, "WORKER_PROTOCOL_ERROR", text);
      } finally {
        await invoker.shutdown();
      }
    }
  }
);

test(
  "oversized frames and unterminated long lines are rejected quickly",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    for (const text of ["declared-oversize", "endless-line"]) {
      const { invoker } = startInvoker(
        inlineManifest(`example.adversarial-long-${text}`)
      );
      const started = Date.now();

      try {
        const final = await settleWithin(
          invoker.invoke(request({ text, key: text })),
          TEST_TIMEOUT_MS - 2000,
          text
        );
        const elapsed = Date.now() - started;

        assert.notEqual(final.status, "succeeded", text);
        assert.ok(
          ["failed", "termination_unknown"].includes(final.status),
          `${text}: status was ${final.status}`
        );
        assert.equal(final.error?.code, "WORKER_PROTOCOL_ERROR", text);
        assert.match(final.error?.message ?? "", /limit/, text);
        assert.ok(
          elapsed < 5000,
          `${text}: took ${elapsed} ms (frame limit ${DEFAULT_MAX_FRAME_BYTES} bytes)`
        );
      } finally {
        await invoker.shutdown();
      }
    }
  }
);

test(
  "unknown operation name is not reported as succeeded",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const { invoker } = startInvoker(
      manifest({
        id: "example.unknown-operation",
        contract: "example.unknown-operation/v1",
        mode: "success"
      })
    );

    try {
      const final = await settleWithin(
        invoker.invoke(
          request({ operation: "no-such-operation", key: "unknown-op" })
        ),
        TEST_TIMEOUT_MS - 2000,
        "unknown-operation"
      );

      assert.notEqual(final.status, "succeeded");
    } finally {
      await invoker.shutdown();
    }
  }
);

test(
  "worker calling an unregistered host method receives an error response",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const { invoker } = startInvoker(
      inlineManifest("example.unknown-host-method")
    );

    try {
      const final = await settleWithin(
        invoker.invoke(
          request({ text: "unknown-host-method", key: "unknown-host" })
        ),
        TEST_TIMEOUT_MS - 2000,
        "unknown-host-method"
      );

      assert.equal(final.status, "succeeded");
      assert.equal(final.outputs.text, "REJECTED");
    } finally {
      await invoker.shutdown();
    }
  }
);

test(
  "a worker that never responds is terminated at the deadline and the host does not wait",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const { invoker } = startInvoker(
      inlineManifest("example.adversarial-silent")
    );
    const started = Date.now();

    try {
      const final = await settleWithin(
        invoker.invoke(
          request({
            text: "silent",
            key: "silent",
            deadlineAt: new Date(Date.now() + 100).toISOString()
          })
        ),
        5000,
        "silent"
      );
      const elapsed = Date.now() - started;

      assert.notEqual(final.status, "succeeded");
      assert.equal(final.status, "termination_unknown");
      assert.ok(elapsed < 5000, `silent worker took ${elapsed} ms`);
    } finally {
      await invoker.shutdown();
    }
  }
);
