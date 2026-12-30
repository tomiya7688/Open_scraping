import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

// テスト対象 shim の絶対 URL。子プロセスの import 文に埋め込む。
const here = dirname(fileURLToPath(import.meta.url));
const shimUrl = pathToFileURL(resolve(here, "..", "worker-shim.mjs")).href;

// 子プロセスで動かす部品エントリ。テスト内で定義し、一時ファイルは作らない。
const entrySource = `
import { serveComponent } from ${JSON.stringify(shimUrl)};
serveComponent({
  echo: (inputs) => ({ text: String(inputs.text).toUpperCase() }),
  rejected: () => ({ ok: false, reason: "INPUT_INVALID" }),
  boom: () => { throw new Error("boom"); },
  empty: () => undefined
});
`;

/*
{
  "責務": { "encodeFrame": "テスト用に JSON-RPC メッセージを Content-Length フレームにする" },
  "処理": [ "JSON 文字列を UTF-8 のバイト列にする", "バイト長のヘッダーを付ける" ],
  "引数": { "message": "送信するメッセージ", "bodyOverride": "本文の代わりに使うバイト列（省略可）" },
  "戻り値": { "frame": "Buffer" }
}
*/
function encodeFrame(message, bodyOverride) {
  const body = bodyOverride ?? Buffer.from(JSON.stringify(message), "utf8");
  return Buffer.concat([
    Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"),
    body
  ]);
}

/*
{
  "責務": { "startWorker": "テスト用の部品子プロセスを起動し、応答を id 単位で待てるようにする" },
  "処理": [
    "node で entrySource を実行する子プロセスを起動する",
    "stdout の Content-Length フレームを解析して蓄積する",
    "request で送信し、同じ id の応答を待つ"
  ],
  "戻り値": { "worker": "{ request, send, close } を持つオブジェクト" },
  "副作用": { "子プロセス": "起動し、close で終了する" }
}
*/
function startWorker() {
  const child = spawn(process.execPath, ["--input-type=module", "-e", entrySource], {
    stdio: ["pipe", "pipe", "pipe"]
  });
  // 受信済みの応答メッセージ
  const received = [];
  // 応答待ちの登録（id が一致したら解決する）
  const waiters = [];
  let buffer = Buffer.alloc(0);
  let expected;

  // 受信バイトを解析し、完成した応答を received に積む
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      if (expected === undefined) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString("ascii"));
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
        if (!waiter.check(message)) waiters.push(waiter);
        else waiter.resolve(message);
      }
    }
  });

  /*
  {
    "責務": { "waitFor": "指定 id の応答が届くまで待つ" },
    "処理": [ "既に届いていれば即座に返す", "無ければ登録して到着を待つ", "5秒で打ち切る" ],
    "引数": { "id": "待つ応答の id" },
    "戻り値": { "message": "Promise。該当する応答" },
    "エラー": { "タイムアウト": "5秒以内に応答が無い" }
  }
  */
  function waitFor(id) {
    const existing = received.find((message) => message.id === id);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout waiting for id " + id)), 5000);
      waiters.push({
        check: (message) => message.id === id,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        }
      });
    });
  }

  return {
    // 1 件のリクエストを送り、同じ id の応答を待つ
    request(message) {
      child.stdin.write(encodeFrame(message));
      return waitFor(message.id);
    },
    // 任意のバイト列をそのまま送る（上限超過などの検査用）
    sendRaw(buffer) {
      child.stdin.write(buffer);
    },
    // 子プロセスを終了する
    close() {
      child.kill();
    },
    // 子プロセスの stdout（応答の全件）
    received
  };
}

// 1 件の invoke リクエストを作る
function invoke(id, operation, inputs) {
  return {
    jsonrpc: "2.0",
    id,
    method: "component.invoke",
    params: {
      request: { schema_version: "0.1", kind: "operation-request", operation_id: "op-" + id, operation, inputs }
    }
  };
}

test("component.initialize は protocol_version と部品情報を返す", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request({
      jsonrpc: "2.0",
      id: 1,
      method: "component.initialize",
      params: { component_id: "open-scraping.test", implementation_version: "9.9.9" }
    });
    assert.deepEqual(response.result, {
      protocol_version: "1",
      component_id: "open-scraping.test",
      implementation_version: "9.9.9"
    });
  } finally {
    worker.close();
  }
});

test("成功した operation は succeeded と outputs を返す", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request(invoke(2, "echo", { text: "abc" }));
    assert.equal(response.jsonrpc, "2.0");
    assert.deepEqual(response.result, {
      schema_version: "0.1",
      kind: "operation-result",
      operation_id: "op-2",
      status: "succeeded",
      outputs: { text: "ABC" }
    });
  } finally {
    worker.close();
  }
});

test("handler の戻り値が undefined なら outputs は空オブジェクトになる", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request(invoke(3, "empty", {}));
    assert.equal(response.result.status, "succeeded");
    assert.deepEqual(response.result.outputs, {});
  } finally {
    worker.close();
  }
});

test("未知の operation は UNKNOWN_OPERATION の失敗になる", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request(invoke(4, "missing", {}));
    assert.equal(response.result.status, "failed");
    assert.deepEqual(response.result.outputs, {});
    assert.equal(response.result.error.code, "UNKNOWN_OPERATION");
    assert.equal(response.result.error.retryable, false);
    assert.equal(typeof response.result.error.message, "string");
  } finally {
    worker.close();
  }
});

test("Object.prototype の名前は未知の operation として扱う", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request(invoke(5, "toString", {}));
    assert.equal(response.result.error.code, "UNKNOWN_OPERATION");
  } finally {
    worker.close();
  }
});

test("{ ok: false, reason } は reason をコードにした失敗になる", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request(invoke(6, "rejected", {}));
    assert.equal(response.result.status, "failed");
    assert.deepEqual(response.result.outputs, {});
    assert.deepEqual(response.result.error, {
      code: "INPUT_INVALID",
      message: "INPUT_INVALID",
      retryable: false
    });
  } finally {
    worker.close();
  }
});

test("handler の例外は COMPONENT_ERROR の失敗になり、部品は動き続ける", async () => {
  const worker = startWorker();
  try {
    const failed = await worker.request(invoke(7, "boom", {}));
    assert.equal(failed.result.status, "failed");
    assert.equal(failed.result.error.code, "COMPONENT_ERROR");
    assert.equal(failed.result.error.message, "boom");
    assert.equal(failed.result.error.retryable, false);

    // 例外の後も次のリクエストに応答できること
    const next = await worker.request(invoke(8, "echo", { text: "x" }));
    assert.equal(next.result.status, "succeeded");
  } finally {
    worker.close();
  }
});

test("component.cancel は accepted: true を返す", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request({
      jsonrpc: "2.0",
      id: 9,
      method: "component.cancel",
      params: { operation_id: "op-x" }
    });
    assert.deepEqual(response.result, { accepted: true });
  } finally {
    worker.close();
  }
});

test("未知のメソッドで id があれば -32601 を返す", async () => {
  const worker = startWorker();
  try {
    const response = await worker.request({ jsonrpc: "2.0", id: 10, method: "no.such.method" });
    assert.equal(response.id, 10);
    assert.deepEqual(response.error, { code: -32601, message: "Method not found" });
  } finally {
    worker.close();
  }
});

test("上限 4MiB を超えるフレームはエラーを返し、部品は終了しない", async () => {
  const worker = startWorker();
  try {
    const length = 4 * 1024 * 1024 + 1;
    // 本文は空白で埋めて読み捨てさせる
    const header = Buffer.from("Content-Length: " + length + "\r\n\r\n", "ascii");
    worker.sendRaw(header);
    worker.sendRaw(Buffer.alloc(length, 0x20));

    // 読み捨てた後に送ったリクエストへの応答を待つ
    await worker.request({ jsonrpc: "2.0", id: 11, method: "component.initialize", params: {} });
    // 上限超過の error（id null）が届いていること
    const exceeded = worker.received.find((message) => message.id === null && message.error);
    assert.ok(exceeded, "上限超過の error 応答が無い");
    assert.equal(exceeded.error.code, -32600);

    // 読み捨て後も次のリクエストに応答できること
    const next = await worker.request({ jsonrpc: "2.0", id: 12, method: "component.initialize", params: { component_id: "c" } });
    assert.equal(next.result.protocol_version, "1");
  } finally {
    worker.close();
  }
});
