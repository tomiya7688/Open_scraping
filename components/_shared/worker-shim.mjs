import process from "node:process";

// フレーム上限（Content-Length の本文バイト数）。4MiB。
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
// ヘッダー上限。これを超えてもヘッダー終端が来ない場合はエラーにする。
const MAX_HEADER_BYTES = 8192;

/*
{
  "責務": { "encodeFrame": "JSON-RPC メッセージを Content-Length フレームのバイト列にする" },
  "処理": [
    "メッセージを UTF-8 の JSON 文字列にする",
    "バイト長を Content-Length ヘッダーに載せる",
    "ヘッダーと本文を連結して返す"
  ],
  "引数": { "message": "送信する JSON-RPC メッセージ" },
  "戻り値": { "frame": "Buffer 化した Content-Length フレーム" },
  "補足": [ "ヘッダーは ASCII、本文は UTF-8 とする" ]
}
*/
function encodeFrame(message) {
  // 本文は UTF-8 のバイト列として長さを数える
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii");
  return Buffer.concat([header, body]);
}

/*
{
  "責務": { "writeMessage": "JSON-RPC メッセージを標準出力へ 1 フレームとして書く" },
  "処理": [ "encodeFrame で変換する", "process.stdout へ書き込む" ],
  "引数": { "message": "送信する JSON-RPC メッセージ" },
  "戻り値": { "result": "なし（undefined）" },
  "副作用": { "process.stdout": "フレームを書き込む" }
}
*/
function writeMessage(message) {
  process.stdout.write(encodeFrame(message));
}

/*
{
  "責務": { "writeError": "リクエスト単位ではない JSON-RPC エラーを返す" },
  "処理": [ "id と code と message から error 応答を組み立てる", "writeMessage で送る" ],
  "引数": {
    "id": "対応するリクエストの id。不明な場合は null",
    "code": "JSON-RPC のエラーコード",
    "message": "エラーの説明"
  },
  "戻り値": { "result": "なし（undefined）" },
  "副作用": { "process.stdout": "error 応答を書き込む" }
}
*/
function writeError(id, code, message) {
  writeMessage({ jsonrpc: "2.0", id, error: { code, message } });
}

/*
{
  "責務": { "buildOperationResult": "operation-result 形式の結果オブジェクトを作る" },
  "処理": [ "schema_version と kind を固定値で入れる", "status に応じて outputs と error を入れる" ],
  "引数": {
    "operationId": "実行したオペレーションの ID",
    "status": "succeeded または failed",
    "outputs": "成功時の出力オブジェクト",
    "error": "失敗時のエラーオブジェクト（成功時は省略）"
  },
  "戻り値": { "result": "operation-result のオブジェクト" },
  "補足": [ "失敗時の outputs は空オブジェクトにする" ]
}
*/
function buildOperationResult(operationId, status, outputs, error) {
  const result = {
    schema_version: "0.1",
    kind: "operation-result",
    operation_id: operationId,
    status,
    outputs: status === "failed" ? {} : outputs
  };
  if (status === "failed") result.error = error;
  return result;
}

/*
{
  "責務": { "runOperation": "component.invoke のリクエストを handler に渡し、operation-result を作る" },
  "処理": [
    "operation 名に対応する handler を探す",
    "無ければ UNKNOWN_OPERATION の失敗結果を返す",
    "handler を実行し、戻り値を結果へ変換する",
    "例外は COMPONENT_ERROR の失敗結果にする"
  ],
  "引数": {
    "handlers": "operation 名から handler 関数へのオブジェクト",
    "request": "component.invoke の params.request（operation_id, operation, inputs）"
  },
  "戻り値": { "result": "Promise。operation-result のオブジェクト" },
  "エラー": {
    "UNKNOWN_OPERATION": "handlers に operation が無い",
    "COMPONENT_ERROR": "handler が例外を投げた",
    "reason の値": "handler が { ok: false, reason } を返した場合、その reason をコードにする"
  }
}
*/
async function runOperation(handlers, request) {
  const operationId = request.operation_id;
  // 自身のプロパティだけを対象にし、Object.prototype の名前を誤認しないようにする
  const handler = Object.prototype.hasOwnProperty.call(handlers, request.operation)
    ? handlers[request.operation]
    : undefined;

  if (typeof handler !== "function") {
    return buildOperationResult(operationId, "failed", {}, {
      code: "UNKNOWN_OPERATION",
      message: "Unknown operation: " + String(request.operation),
      retryable: false
    });
  }

  try {
    // 入力が無い場合は空オブジェクトとして handler に渡す
    const value = await handler(request.inputs ?? {}, request);

    // handler が失敗を値で返した場合は reason をエラーコードにする
    if (value !== null && typeof value === "object" && value.ok === false) {
      const reason = String(value.reason ?? "COMPONENT_FAILED");
      return buildOperationResult(operationId, "failed", {}, {
        code: reason,
        message: reason,
        retryable: false
      });
    }

    return buildOperationResult(operationId, "succeeded", value ?? {});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return buildOperationResult(operationId, "failed", {}, {
      code: "COMPONENT_ERROR",
      message,
      retryable: false
    });
  }
}

/*
{
  "責務": { "dispatch": "受信した JSON-RPC メッセージを種類ごとに処理し、必要な応答を送る" },
  "処理": [
    "jsonrpc と method の形式を確認する",
    "通知（id なし）は応答せずに終わる",
    "initialize, invoke, cancel を処理する",
    "未知のメソッドには -32601 を返す"
  ],
  "引数": {
    "handlers": "operation 名から handler 関数へのオブジェクト",
    "message": "受信した JSON-RPC メッセージ（JSON.parse 済み）"
  },
  "戻り値": { "result": "Promise。応答を送り終えたら解決する" },
  "エラー": { "-32600": "jsonrpc または method の形式が不正", "-32601": "未知のメソッド" },
  "補足": [ "invoke は非同期に処理するため、他のメッセージを待たせない" ]
}
*/
async function dispatch(handlers, message) {
  // JSON-RPC 2.0 の形式でない場合はエラーを返す（id が不明なら null）
  if (message === null || typeof message !== "object" || message.jsonrpc !== "2.0" ||
      typeof message.method !== "string") {
    const id = message !== null && typeof message === "object" && "id" in message ? message.id : null;
    writeError(id, -32600, "Invalid JSON-RPC request");
    return;
  }

  // id が無い通知には応答しない
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");

  if (message.method === "component.initialize") {
    if (hasId) {
      writeMessage({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocol_version: "1",
          component_id: message.params?.component_id,
          implementation_version: message.params?.implementation_version
        }
      });
    }
    return;
  }

  if (message.method === "component.invoke") {
    const request = message.params?.request;
    if (request === null || typeof request !== "object") {
      if (hasId) writeError(message.id, -32602, "Invalid params: request is required");
      return;
    }
    // 結果は invoke の JSON-RPC result として返す
    const result = await runOperation(handlers, request);
    if (hasId) writeMessage({ jsonrpc: "2.0", id: message.id, result });
    return;
  }

  if (message.method === "component.cancel") {
    // 現在の handler は協調キャンセルに対応していないため、受理のみ返す
    if (hasId) writeMessage({ jsonrpc: "2.0", id: message.id, result: { accepted: true } });
    return;
  }

  if (hasId) writeError(message.id, -32601, "Method not found");
}

/*
{
  "責務": { "serveComponent": "標準入出力で Content-Length フレームの JSON-RPC を受け、部品の handler を呼ぶ" },
  "処理": [
    "stdin からバイト列を蓄積する",
    "ヘッダー終端と Content-Length を読み、本文を取り出す",
    "4MiB を超えるフレームは本文を読み捨てて error 応答を返す",
    "取り出したメッセージを dispatch に渡す"
  ],
  "引数": {
    "handlers": "{ operation名: (inputs, request) => outputs | { ok: false, reason } } の形のオブジェクト"
  },
  "戻り値": { "result": "なし（undefined）。stdin の終了まで動く" },
  "副作用": {
    "process.stdin": "data イベントを購読する",
    "process.stdout": "JSON-RPC の応答フレームを書き込む"
  },
  "エラー": {
    "フレーム上限超過": "-32600 の error を id null で返し、プロセスは終了しない",
    "ヘッダー不正": "-32600 の error を id null で返し、そのフレームを捨てる",
    "JSON 解析失敗": "-32700 の error を id null で返す"
  },
  "補足": [ "プロセスは終了させず、stdin が閉じられたら Node.js の既定動作で終了する" ]
}
*/
export function serveComponent(handlers) {
  // 受信途中のバイト列
  let buffer = Buffer.alloc(0);
  // 本文の読み取り待ちバイト数（ヘッダー解析済みで本文待ちの時のみ）
  let expectedBytes;
  // 上限超過フレームを読み捨てる残りバイト数
  let discardBytes = 0;

  // 受信バイトを順に解析し、完成したフレームを dispatch へ渡す
  function drain() {
    while (true) {
      // 上限超過フレームの本文は保持せず捨てる
      if (discardBytes > 0) {
        const n = Math.min(discardBytes, buffer.length);
        buffer = buffer.subarray(n);
        discardBytes -= n;
        if (discardBytes > 0) return;
      }

      if (expectedBytes === undefined) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd < 0) {
          // ヘッダーが上限を超えても終端が来ない場合は受信を捨てる
          if (buffer.length > MAX_HEADER_BYTES) {
            writeError(null, -32600, "JSON-RPC header exceeds size limit");
            buffer = Buffer.alloc(0);
          }
          return;
        }

        const rawHeader = buffer.subarray(0, headerEnd).toString("ascii");
        buffer = buffer.subarray(headerEnd + 4);

        const match = /Content-Length:\s*(\d+)/i.exec(rawHeader);
        if (!match) {
          writeError(null, -32600, "Missing or invalid Content-Length header");
          continue;
        }

        const length = Number(match[1]);
        if (!Number.isSafeInteger(length)) {
          writeError(null, -32600, "Invalid Content-Length header");
          continue;
        }

        // 上限超過時は本文を読み捨て、プロセスは終了させない
        if (length > MAX_FRAME_BYTES) {
          writeError(null, -32600, "JSON-RPC frame exceeds limit: " + length + " > " + MAX_FRAME_BYTES);
          discardBytes = length;
          continue;
        }
        expectedBytes = length;
      }

      // 本文がまだ揃っていなければ次の data を待つ
      if (buffer.length < expectedBytes) return;

      const body = buffer.subarray(0, expectedBytes);
      buffer = buffer.subarray(expectedBytes);
      expectedBytes = undefined;

      let message;
      try {
        message = JSON.parse(body.toString("utf8"));
      } catch {
        writeError(null, -32700, "Parse error: invalid JSON");
        continue;
      }

      // 非同期処理の例外で全体を止めないよう、個別に捕捉する
      dispatch(handlers, message).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        writeError(null, -32603, "Internal error: " + message);
      });
    }
  }

  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    drain();
  });
}
