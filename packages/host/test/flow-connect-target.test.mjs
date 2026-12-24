import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";
import tls from "node:tls";

import { runFlow } from "../dist/index.js";

const componentDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);

// 自己署名証明書を作る。openssl が無ければ null を返す。
function makeCert(dir) {
  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"),
      "-days", "1", "-subj", "/CN=localhost",
      "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"
    ], { stdio: "ignore" });
    return { key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) };
  } catch {
    return null;
  }
}

const dir = mkdtempSync(join(tmpdir(), "flow-connect-target-"));
const pems = makeCert(dir);
const skip = pems === null ? "openssl が利用できないため skip" : false;

// 名前解決を注入する。どのホスト名も 127.0.0.1 に解決する（外部ネットワークへは出ない）
const lookupLoopback = async () => [{ address: "127.0.0.1", family: 4 }];

test.after(() => rmSync(dir, { recursive: true, force: true }));

// 重複除去の部品を1ノードだけ持つ最小フロー。destinations の対象ノードは "detect"
function flow() {
  const b64 = (text) => Buffer.from(text).toString("base64");
  return {
    schema_version: "0.3",
    kind: "flow",
    id: "connect-target-flow",
    inputs: {
      items: {
        type: "open-scraping.byte-items/v1",
        value: [
          { id: "a", bytes: b64("same") },
          { id: "b", bytes: b64("other") }
        ]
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
    nodes: [
      { id: "detect", component: "dedupe", operation: "detect", inputs: { items: { $ref: "flow.inputs.items" } } }
    ],
    execution: { max_parallel_nodes: 1, timeout_ms: 10000, on_node_failure: "stop" },
    outputs: { result: { $ref: "nodes.detect.outputs.result" } }
  };
}

// 自己署名の TLS サーバを立てて fn に port を渡す
async function withServer(fn) {
  const server = tls.createServer({ key: pems.key, cert: pems.cert }, (s) => s.on("error", () => {}));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test("宣言あり・許可ありなら接続を検証してフローが成功する", { skip }, async () => {
  await withServer(async (port) => {
    const result = await runFlow(flow(), {
      manifest_paths: [componentDir],
      run_id: "connect-allowed",
      destinations: { detect: { host: "localhost", port } },
      destinationGrantFor: () => ({ allowedCidrs: ["127.0.0.1/32"] }),
      destination_options: { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.snapshot.status, "succeeded");
  });
});

test("宣言あり・許可の関数が undefined を返すと、接続せずノードを失敗にする", async () => {
  const result = await runFlow(flow(), {
    manifest_paths: [componentDir],
    run_id: "connect-not-granted",
    destinations: { detect: { host: "localhost", port: 443 } },
    destinationGrantFor: () => undefined
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "execute");
  assert.match(result.reason, /destination_not_granted: node detect/);
});

test("宣言あり・許可の CIDR が合わなければ、接続検証の失敗でノードを失敗にする", { skip }, async () => {
  await withServer(async (port) => {
    const result = await runFlow(flow(), {
      manifest_paths: [componentDir],
      run_id: "connect-cidr-miss",
      destinations: { detect: { host: "localhost", port } },
      destinationGrantFor: () => ({ allowedCidrs: ["10.0.0.0/8"] }),
      destination_options: { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    });
    assert.equal(result.ok, false);
    assert.equal(result.stage, "execute");
    assert.match(result.reason, /destination_no_eligible_address: node detect/);
  });
});

test("接続先の宣言が無ければ従来どおり実行される（許可の関数は呼ばれない）", async () => {
  let grantCalls = 0;
  const result = await runFlow(flow(), {
    manifest_paths: [componentDir],
    run_id: "connect-none",
    destinationGrantFor: () => {
      grantCalls += 1;
      return undefined;
    }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(grantCalls, 0);
});

test("宣言のノードIDがフローに無ければ plan の失敗値になる", async () => {
  const result = await runFlow(flow(), {
    manifest_paths: [componentDir],
    run_id: "connect-unknown-node",
    destinations: { missing: { host: "localhost", port: 443 } },
    destinationGrantFor: () => ({ allowedCidrs: ["127.0.0.1/32"] })
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "plan");
  assert.match(result.reason, /unknown node missing/);
});
