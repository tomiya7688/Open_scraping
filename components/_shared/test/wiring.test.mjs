import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after } from "node:test";

// components/ の絶対パス（このファイルは components/_shared/test/ にある）
const componentsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// 契約パッケージのビルド成果物
const contractsIndex = resolve(componentsDir, "..", "packages", "contracts", "dist", "index.js");
// 1 回の応答を待つ上限（ミリ秒）
const RESPONSE_TIMEOUT_MS = 5000;

if (!existsSync(contractsIndex)) {
  throw new Error(
    "packages/contracts/dist/index.js が見つかりません。npm run build --workspace @open-scraping/contracts を先に実行してください"
  );
}

const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);

// 失敗理由の分類名（集計と出力で共通に使う）
const REASON = {
  MANIFEST: "manifest 不正",
  NO_WORKER: "worker 無し",
  UNKNOWN_OPERATION: "UNKNOWN_OPERATION",
  INIT: "worker 初期化失敗"
};

// 部品ごとの検査結果を集めて、最後に集計を出力する
const results = [];

/*
{
  "責務": { "listComponents": "components/ 直下で _shared を除き manifest.json を持つ部品名を返す" },
  "処理": [
    "components/ 直下のディレクトリを列挙する",
    "_shared を除外する",
    "manifest.json があるものだけ残し、名前順に並べる"
  ],
  "戻り値": { "names": "部品ディレクトリ名の配列" }
}
*/
function listComponents() {
  return readdirSync(componentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "_shared")
    .filter((entry) => existsSync(join(componentsDir, entry.name, "manifest.json")))
    .map((entry) => entry.name)
    .sort();
}

/*
{
  "責務": { "collectOperationNames": "manifest の contracts から operation 名を重複なしで集める" },
  "処理": [ "contracts の operations を順に読む", "name を集合に入れる", "挿入順の配列にする" ],
  "引数": { "manifest": "JSON.parse 済みの manifest（不正形式でも可）" },
  "戻り値": { "names": "operation 名の配列" },
  "補足": [ "形式が崩れている要素は読み飛ばす" ]
}
*/
function collectOperationNames(manifest) {
  const names = new Set();
  for (const contract of Array.isArray(manifest?.contracts) ? manifest.contracts : []) {
    for (const operation of Array.isArray(contract?.operations) ? contract.operations : []) {
      if (typeof operation?.name === "string") names.add(operation.name);
    }
  }
  return [...names];
}

/*
{
  "責務": { "startWorkerProcess": "部品の worker.mjs を子プロセスで起動し、JSON-RPC の送受信を行えるようにする" },
  "処理": [
    "部品ディレクトリを cwd にして node worker.mjs を起動する",
    "stdout の Content-Length フレームを解析して応答を蓄積する",
    "request で送信し、同じ id の応答を制限時間内に待つ"
  ],
  "引数": { "dir": "部品ディレクトリの絶対パス" },
  "戻り値": { "worker": "{ request, close } を持つオブジェクト" },
  "副作用": { "子プロセス": "起動し、close で終了する" },
  "エラー": { "タイムアウト": "RESPONSE_TIMEOUT_MS 以内に応答が無い" }
}
*/
function startWorkerProcess(dir) {
  const child = spawn(process.execPath, ["worker.mjs"], { cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
  // 受信済みの応答
  const received = [];
  // 応答待ちの登録
  const waiters = [];
  // 子プロセスが即終了した場合の理由
  let exitError;
  let buffer = Buffer.alloc(0);
  let expected;

  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    try {
      while (true) {
        if (expected === undefined) {
          const end = buffer.indexOf("\r\n\r\n");
          if (end < 0) return;
          const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString("ascii"));
          if (!match) throw new Error("Content-Length ヘッダーが無い応答");
          buffer = buffer.subarray(end + 4);
          expected = Number(match[1]);
        }
        if (buffer.length < expected) return;
        const body = buffer.subarray(0, expected);
        buffer = buffer.subarray(expected);
        expected = undefined;
        const message = JSON.parse(body.toString("utf8"));
        received.push(message);
        for (const waiter of waiters.splice(0)) {
          if (message.id === waiter.id) waiter.resolve(message);
          else waiters.push(waiter);
        }
      }
    } catch (error) {
      exitError = error;
      child.kill();
    }
  });

  child.on("error", (error) => {
    exitError = error;
  });
  child.on("exit", (code, signal) => {
    if (exitError === undefined) exitError = new Error("worker が終了した (code=" + code + ", signal=" + signal + ")");
    // 待機中の要求はここで失敗させる
    for (const waiter of waiters.splice(0)) waiter.reject(exitError);
  });

  return {
    // 1 件のリクエストを送り、同じ id の応答を待つ
    request(message) {
      const existing = received.find((item) => item.id === message.id);
      if (existing) return Promise.resolve(existing);
      if (exitError !== undefined) return Promise.reject(exitError);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("応答タイムアウト (id=" + message.id + ")")),
          RESPONSE_TIMEOUT_MS
        );
        waiters.push({
          id: message.id,
          resolve: (response) => {
            clearTimeout(timer);
            resolve(response);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          }
        });
        const body = Buffer.from(JSON.stringify(message), "utf8");
        child.stdin.write(Buffer.concat([
          Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"),
          body
        ]));
      });
    },
    // 子プロセスを終了する
    close() {
      child.kill();
    }
  };
}

/*
{
  "責務": { "checkComponent": "1 部品の manifest 検証と worker の配線を確かめ、失敗理由の一覧を返す" },
  "処理": [
    "manifest.json を読んで JSON として解析する",
    "validateComponentManifest で検証する",
    "runtime が無い部品は worker 検査を省く",
    "worker.mjs の存在を確かめる",
    "initialize を送り、各 operation に空の inputs で invoke を送る",
    "UNKNOWN_OPERATION が返った operation を失敗理由にする"
  ],
  "引数": { "name": "部品ディレクトリ名" },
  "戻り値": {
    "result": "{ component, status: \"wired\"|\"failed\"|\"skipped\", reasons: [{ category, detail }] }"
  },
  "副作用": { "子プロセス": "worker.mjs を起動し、検査後に終了する" }
}
*/
async function checkComponent(name) {
  const dir = join(componentsDir, name);
  // 失敗理由を分類付きで集める
  const reasons = [];
  let manifest;
  let manifestText;

  try {
    manifestText = readFileSync(join(dir, "manifest.json"), "utf8");
    manifest = JSON.parse(manifestText);
  } catch (error) {
    reasons.push({ category: REASON.MANIFEST, detail: "JSON 解析失敗: " + error.message });
  }

  if (manifest !== undefined) {
    const validated = validateComponentManifest(manifest);
    if (!validated.ok) {
      const codes = validated.diagnostics.map((item) => item.code + "@" + item.path).join(", ");
      reasons.push({ category: REASON.MANIFEST, detail: codes || "検証失敗" });
    }
  }

  // runtime が無い部品は worker の配線対象外
  if (manifest?.runtime === undefined) {
    return { component: name, status: reasons.length > 0 ? "failed" : "skipped", reasons };
  }

  const workerPath = join(dir, "worker.mjs");
  if (!existsSync(workerPath) || !statSync(workerPath).isFile()) {
    reasons.push({ category: REASON.NO_WORKER, detail: "worker.mjs が存在しない" });
    return { component: name, status: "failed", reasons };
  }

  const worker = startWorkerProcess(dir);
  try {
    const initialized = await worker.request({
      jsonrpc: "2.0",
      id: "init",
      method: "component.initialize",
      // ホスト（packages/host/src/worker-session.ts）と同じ初期化パラメータを送る
      params: {
        protocol_version: "1",
        component_id: manifest.id,
        implementation_version: manifest.version
      }
    }).catch((error) => ({ error: { code: "NO_RESPONSE", message: error.message } }));

    if (initialized.result === undefined) {
      reasons.push({ category: REASON.INIT, detail: initialized.error?.message ?? "応答なし" });
      return { component: name, status: "failed", reasons };
    }

    // 各 operation が配線されているかを、空の inputs で確かめる
    for (const operation of collectOperationNames(manifest)) {
      const id = "invoke-" + operation;
      const response = await worker.request({
        jsonrpc: "2.0",
        id,
        method: "component.invoke",
        params: {
          request: {
            schema_version: "0.1",
            kind: "operation-request",
            operation_id: "wiring-" + operation,
            operation,
            inputs: {}
          }
        }
      }).catch((error) => ({ error: { code: "NO_RESPONSE", message: error.message } }));

      const code = response.result?.error?.code ?? response.error?.code;
      if (code === "UNKNOWN_OPERATION") {
        reasons.push({ category: REASON.UNKNOWN_OPERATION, detail: "operation=" + operation });
      }
    }
  } finally {
    worker.close();
  }

  return { component: name, status: reasons.length > 0 ? "failed" : "wired", reasons };
}

for (const name of listComponents()) {
  test("配線: " + name, async () => {
    const result = await checkComponent(name);
    results.push(result);
    if (result.status === "failed") {
      const summary = result.reasons.map((reason) => "[" + reason.category + "] " + reason.detail).join("; ");
      assert.fail(name + " の配線に失敗: " + summary);
    }
  });
}

after(() => {
  // 失敗部品と理由を一覧にし、カテゴリ別の件数も出す
  const counts = { wired: 0, skipped: 0, failed: 0 };
  const byCategory = {};
  const lines = [];
  for (const result of results) {
    counts[result.status] += 1;
    for (const reason of result.reasons) {
      byCategory[reason.category] = (byCategory[reason.category] ?? 0) + 1;
    }
    if (result.reasons.length > 0) {
      lines.push("  - " + result.component + ": " + result.reasons.map((reason) => reason.category + " (" + reason.detail + ")").join(", "));
    }
  }
  console.log("[wiring] 配線OK=" + counts.wired + " 対象外(runtimeなし)=" + counts.skipped + " 失敗=" + counts.failed);
  console.log("[wiring] 理由別件数: " + JSON.stringify(byCategory));
  for (const line of lines) console.log("[wiring]" + line);
});
