import assert from "node:assert/strict";
import test from "node:test";

import {
  validateComponentManifest,
  validateDataRef,
  validateFlowConfig,
  validateFlowStructure,
  validateOperationMessage
} from "../dist/index.js";

// 設計書 docs/developer/reliability/security-enforcement.md の「6. 実装時の必須反例（安全受入）」のうち、
// 契約（フロー設定・部品マニフェスト・DataRef・操作メッセージ）の検証器で今すぐ確かめられるものだけを置く。
// 各テストは「危険な入力が拒否される」「曖昧な入力が成功扱いにならない」「例外で落ちず診断になる」を確かめる。

// 既存の docs/examples/local-processing.json と同じ形のフローを、テストごとに複製して使う。
function baseFlow() {
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "local-processing",
    inputs: {
      text: {
        type: "example.text/v1",
        value: "open scraping"
      }
    },
    components: {
      transform: {
        implementation: "example.local-uppercase",
        contract: "example.text-transform/v1",
        config: {},
        implementation_version: "0.0.0-example"
      }
    },
    nodes: [
      {
        id: "transform",
        component: "transform",
        operation: "transform",
        inputs: {
          text: { $ref: "flow.inputs.text" }
        }
      }
    ],
    execution: {
      max_parallel_nodes: 1,
      timeout_ms: 10000,
      on_node_failure: "stop"
    },
    outputs: {
      text: { $ref: "nodes.transform.outputs.text" }
    }
  };
}

// 設計書の反例「署名済み部品が情報を漏洩しようとする」に対応する、最小の部品マニフェスト。
function baseManifest() {
  return {
    schema_version: "0.1",
    kind: "component-manifest",
    id: "example.local-uppercase",
    version: "0.0.0-example",
    protocol: {
      name: "open-scraping.component-rpc",
      version: "1"
    },
    contracts: [
      {
        id: "example.text-transform/v1",
        capabilities: [],
        operations: [
          {
            name: "transform",
            inputs: { text: { type: "example.text/v1" } },
            outputs: { text: { type: "example.text/v1" } }
          }
        ]
      }
    ],
    settings_schema: { type: "object" },
    bindings: {},
    permissions: [],
    cancellation: { mode: "cooperative", grace_ms: 1000 },
    runtime: { transport: "stdio-jsonrpc", command: "example-worker" }
  };
}

function baseDataRef() {
  return {
    schema_version: "0.1",
    kind: "data-ref",
    type: "scraping.collection/v1",
    provider: "storage",
    ref: "collection-1",
    revision: "1",
    access: { mode: "host-mediated" },
    lifetime: { scope: "ttl", expires_at: "2026-09-24T00:00:00Z" },
    persistence: { state: "ephemeral" },
    dispose_required: true
  };
}

function codes(result) {
  return new Set(result.diagnostics.map((diagnostic) => diagnostic.code));
}

// 反例: 未知フィールドの混入（フロー設定）。スキーマ段階で拒否され、成功扱いにならないこと。
test("flow: an unknown top-level field is rejected by structure and full validation", () => {
  const flow = baseFlow();
  flow.run_as_root = true;

  const structure = validateFlowStructure(flow);
  assert.equal(structure.ok, false);
  assert.ok(structure.diagnostics.length > 0);

  const full = validateFlowConfig(flow, [baseManifest()]);
  assert.equal(full.ok, false);
});

// 反例: プロトタイプ汚染のキー（__proto__, constructor）。JSON.parse で自前プロパティとして入れた値を
// 拒否し、Object.prototype を汚染しないこと。
test("flow: prototype-polluting keys are rejected and do not pollute Object.prototype", () => {
  const polluted = JSON.parse(
    '{"schema_version":"0.3","kind":"flow","id":"x","inputs":{"__proto__":{"type":"example.text/v1","value":"a"}},' +
      '"components":{},"nodes":[],"execution":{"max_parallel_nodes":1,"timeout_ms":1,"on_node_failure":"stop"},"outputs":{}}'
  );

  const result = validateFlowConfig(polluted, []);
  assert.equal(result.ok, false);
  assert.equal(({}).type, undefined, "Object.prototype must not be polluted");

  const constructorKey = baseFlow();
  constructorKey.components.constructor = {
    implementation: "example.local-uppercase",
    contract: "example.text-transform/v1",
    config: {},
    implementation_version: "0.0.0-example"
  };
  const constructorResult = validateFlowConfig(constructorKey, [baseManifest()]);
  assert.equal(constructorResult.ok, true, "constructor is an ordinary own key of a plain object and must be validated as data");
});

// 反例: __proto__ キーは UNSAFE_KEY で拒否され、Object.prototype は汚染されない。
test("flow/dataref: __proto__ key yields UNSAFE_KEY and Object.prototype stays clean", () => {
  const polluted = JSON.parse('{"inputs":{"__proto__":{"polluted":true}}}');
  const result = validateFlowStructure(polluted);
  assert.equal(result.ok, false);
  assert.ok(codes(result).has("UNSAFE_KEY"), JSON.stringify(result.diagnostics));
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(({}).polluted, undefined);
});

// 反例: 参照先の存在しないノード。暗黙の付け替えをせず DANGLING_REF として拒否すること。
test("flow: a reference to a missing node is reported as DANGLING_REF and fails", () => {
  const flow = baseFlow();
  flow.outputs = {
    text: { $ref: "nodes.ghost.outputs.text" }
  };

  const result = validateFlowConfig(flow, [baseManifest()]);
  assert.equal(result.ok, false);
  assert.ok(codes(result).has("DANGLING_REF"), JSON.stringify(result.diagnostics));
});

// 反例: 循環参照（ノード同士の依存が閉じる）。NODE_CYCLE を含む失敗になり、無限ループしないこと。
test("flow: a node dependency cycle fails and does not loop forever", () => {
  const flow = baseFlow();
  flow.nodes = [
    {
      id: "a",
      component: "transform",
      operation: "transform",
      inputs: { text: { $ref: "nodes.b.outputs.text" } }
    },
    {
      id: "b",
      component: "transform",
      operation: "transform",
      inputs: { text: { $ref: "nodes.a.outputs.text" } }
    }
  ];
  flow.outputs = { text: { $ref: "nodes.a.outputs.text" } };

  const result = validateFlowConfig(flow, [baseManifest()]);
  assert.equal(result.ok, false);
  assert.ok(codes(result).has("NODE_CYCLE"), JSON.stringify(result.diagnostics));
});

// 反例: 未知フィールドの混入（部品マニフェスト）。権限を増やす余地を残さず拒否すること。
test("manifest: an unknown field that could widen permissions is rejected", () => {
  const manifest = baseManifest();
  manifest.permissions_extra = { network: "any", secrets: "all" };

  const result = validateComponentManifest(manifest);
  assert.equal(result.ok, false);
});

// 反例: 巨大・深いネスト入力。例外で落ちず、診断付きの結果を返すこと。
test("flow: an extremely deep or long input becomes a diagnostic, not an exception", () => {
  const longId = baseFlow();
  longId.id = "x".repeat(1_000_000);
  assert.doesNotThrow(() => validateFlowStructure(longId));
  const longResult = validateFlowStructure(longId);
  assert.equal(typeof longResult.ok, "boolean");

  let nested = {};
  let cursor = nested;
  for (let depth = 0; depth < 5000; depth += 1) {
    cursor.next = {};
    cursor = cursor.next;
  }
  const deep = baseFlow();
  deep.components.transform.config = nested;

  let deepResult;
  assert.doesNotThrow(() => {
    deepResult = validateFlowConfig(deep, [baseManifest()]);
  });
  assert.equal(typeof deepResult.ok, "boolean");
  assert.ok(Array.isArray(deepResult.diagnostics));
});

// 反例: DataRef の未知フィールド（秘密や許可外の情報を運ぶ余地）。拒否されること。
test("DataRef: an unknown field that could carry a secret is rejected", () => {
  const ref = baseDataRef();
  ref.secret_token = "should-not-be-accepted";

  const result = validateDataRef(ref);
  assert.equal(result.ok, false);
});

// 反例: 操作メッセージの未知の種別と未知フィールド。成功扱いにならないこと。
test("operation message: an unknown kind or extra field is rejected", () => {
  const unknownKind = {
    schema_version: "0.1",
    kind: "shell-exec",
    operation_id: "op-1",
    command: "rm -rf /"
  };
  assert.equal(validateOperationMessage(unknownKind).ok, false);

  const extraField = {
    schema_version: "0.1",
    kind: "operation-cancel",
    operation_id: "op-1",
    requested_at: "2026-09-24T00:00:00Z",
    reason: "user_requested",
    run_as: "root"
  };
  assert.equal(validateOperationMessage(extraField).ok, false);
});
