import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after } from "node:test";

// 本部品のディレクトリ（このファイルは test/ の直下にある）
const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 契約パッケージのビルド成果物（npm run test:components の前段でビルドされる）
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");
const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);

// 1 回の応答を待つ上限（ミリ秒）
const RESPONSE_TIMEOUT_MS = 5000;

// 起動した worker。after で必ず終了させる
const children = [];
after(() => {
  for (const child of children) child.kill();
});

/*
{
  "責務": { "startWorker": "worker.mjs を子プロセスで起動し、JSON-RPC の request/応答を行えるようにする" },
  "処理": [
    "本部品のディレクトリを cwd にして node worker.mjs を起動する",
    "stdout の Content-Length フレームを読み、id ごとに応答を解決する",
    "request はフレームにして stdin へ書く"
  ],
  "戻り値": { "worker": "{ request(message) } を持つオブジェクト。request は応答の Promise を返す" },
  "副作用": { "子プロセス": "起動し、after で終了させる" },
  "エラー": { "タイムアウト": "RESPONSE_TIMEOUT_MS 以内に応答が無いと reject する" }
}
*/
function startWorker() {
  const child = spawn(process.execPath, ["worker.mjs"], { cwd: componentDir, stdio: ["pipe", "pipe", "pipe"] });
  children.push(child);
  // 応答待ちの登録（id と resolve）
  const waiters = new Map();
  let buffer = Buffer.alloc(0);
  let expected;

  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      if (expected === undefined) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString("ascii"));
        buffer = buffer.subarray(end + 4);
        expected = match ? Number(match[1]) : 0;
      }
      if (buffer.length < expected) return;
      const body = buffer.subarray(0, expected);
      buffer = buffer.subarray(expected);
      expected = undefined;
      const message = JSON.parse(body.toString("utf8"));
      const waiter = waiters.get(message.id);
      if (waiter) {
        waiters.delete(message.id);
        waiter(message);
      }
    }
  });

  return {
    request(message) {
      const body = Buffer.from(JSON.stringify(message), "utf8");
      const frame = Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
      return new Promise((resolveResponse, rejectResponse) => {
        const timer = setTimeout(() => {
          waiters.delete(message.id);
          rejectResponse(new Error("応答がタイムアウトしました"));
        }, RESPONSE_TIMEOUT_MS);
        waiters.set(message.id, (response) => {
          clearTimeout(timer);
          resolveResponse(response);
        });
        child.stdin.write(frame);
      });
    }
  };
}

/*
{
  "責務": { "invoke": "worker に component.invoke を 1 回送り、operation-result を返す" },
  "処理": [ "JSON-RPC の request を組み立てる", "worker へ送り応答の result を返す" ],
  "引数": {
    "worker": "startWorker が返したオブジェクト",
    "id": "JSON-RPC の id",
    "operation": "operation 名",
    "inputs": "入力オブジェクト"
  },
  "戻り値": { "result": "operation-result のオブジェクト" }
}
*/
async function invoke(worker, id, operation, inputs) {
  const response = await worker.request({
    jsonrpc: "2.0",
    id,
    method: "component.invoke",
    params: { request: { operation_id: "op-" + id, operation, inputs } }
  });
  return response.result;
}

// 合成した 1x1 の PNG の先頭（IHDR まで）を base64 にしたもの
const PNG_1X1 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from("IHDR", "ascii"),
  Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
  Buffer.alloc(4)
]).toString("base64");

test("manifest は validateComponentManifest で ok になる", () => {
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const check = validateComponentManifest(manifest);
  assert.equal(check.ok, true, JSON.stringify(check.diagnostics));
  assert.deepEqual(manifest.contracts[0].operations.map((op) => op.name), ["inspect_capture"]);
  assert.deepEqual(Object.keys(manifest.contracts[0].operations[0].outputs), ["format", "width", "height", "mismatch"]);
  assert.deepEqual(manifest.permissions, []);
});

test("worker: inspect_capture は PNG の形式と寸法を outputs に返す", async () => {
  const worker = startWorker();
  const result = await invoke(worker, 1, "inspect_capture", { data_base64: PNG_1X1, mime: "image/png" });
  assert.equal(result.status, "succeeded");
  assert.deepEqual(result.outputs, { format: "png", width: 1, height: 1, mismatch: false });
});

test("worker: mime の食い違いは mismatch で返す", async () => {
  const worker = startWorker();
  const result = await invoke(worker, 2, "inspect_capture", { data_base64: PNG_1X1, mime: "image/jpeg" });
  assert.equal(result.status, "succeeded");
  assert.equal(result.outputs.mismatch, true);
});

test("worker: 上限超過は capture_too_large の failed になる", async () => {
  const worker = startWorker();
  const result = await invoke(worker, 3, "inspect_capture", { data_base64: PNG_1X1, max_base64_length: 2 });
  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "capture_too_large");
  assert.deepEqual(result.outputs, {});
});

test("worker: 不正な寸法は invalid_dimensions の failed になる", async () => {
  const worker = startWorker();
  const zeroWidth = Buffer.from(PNG_1X1, "base64");
  zeroWidth.writeUInt32BE(0, 16);
  const result = await invoke(worker, 4, "inspect_capture", { data_base64: zeroWidth.toString("base64") });
  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "invalid_dimensions");
});

test("worker: 未知の operation は UNKNOWN_OPERATION になる", async () => {
  const worker = startWorker();
  const result = await invoke(worker, 5, "decode_pixels", { data_base64: PNG_1X1 });
  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "UNKNOWN_OPERATION");
});
