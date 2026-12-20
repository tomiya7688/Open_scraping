// 全部品の worker に敵対的な入力を送る検査（実サイト不要）。
// 各部品の manifest.json の runtime 指定で worker を子プロセスとして起動し、
// 全 operation に空オブジェクト・型違い・1MB の文字列・深さ200のネスト・__proto__/constructor のキーを送る。
// worker が落ちずに JSON-RPC の応答（result または error）を 5 秒以内に返すことを確かめる。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// components/ の絶対パス（このファイルは components/_shared/test/ にある）
const componentsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// 1 件の応答を待つ上限（ミリ秒）
const RESPONSE_TIMEOUT_MS = 5000;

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
  "責務": { "ownProperty": "指定の名前を自身のプロパティとして持つオブジェクトを作る（__proto__ も対象）" },
  "処理": [
    "空のオブジェクトを作る",
    "defineProperty で自身のプロパティとして値を置く。代入では __proto__ が予約名として扱われるため使わない"
  ],
  "引数": {
    "key": "プロパティ名（__proto__ や constructor を含みうる）",
    "value": "プロパティの値"
  },
  "戻り値": { "object": "key を自身のプロパティに持つオブジェクト" }
}
*/
function ownProperty(key, value) {
  const object = {};
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
  return object;
}

/*
{
  "責務": { "deepObject": "指定の深さまでネストしたオブジェクトを作る" },
  "処理": [ "葉の値から始め、深さの回数だけ { n: 値 } で包む" ],
  "引数": { "depth": "ネストの深さ" },
  "戻り値": { "object": "深くネストしたオブジェクト" }
}
*/
function deepObject(depth) {
  let value = "leaf";
  for (let i = 0; i < depth; i += 1) {
    value = { n: value };
  }
  return value;
}

/*
{
  "責務": { "buildCases": "operation の inputs 定義から敵対的入力の一覧を作る" },
  "処理": [
    "空オブジェクトの入力を 1 件作る",
    "各入力キーに、文字列・数値・配列・null の型違いを 1 件ずつ入れる",
    "各入力キーに 1MB の文字列、深さ200のネスト、__proto__ を含む値を 1 件ずつ入れる",
    "__proto__ と constructor のキーを直接持つ入力を 1 件作る"
  ],
  "引数": { "operation": "manifest の operation 定義（name と inputs を持つ）" },
  "戻り値": { "cases": "{ label, inputs } の配列" }
}
*/
function buildCases(operation) {
  const keys = Object.keys(operation.inputs ?? {});
  const cases = [{ label: "空オブジェクト", inputs: {} }];

  for (const key of keys) {
    const wrongTypes = [
      ["文字列", "adversarial-string"],
      ["数値", 12345],
      ["配列", [1, "two", null]],
      ["null", null]
    ];
    for (const [typeName, value] of wrongTypes) {
      cases.push({ label: `${key} に${typeName}`, inputs: ownProperty(key, value) });
    }
    cases.push({ label: `${key} に1MBの文字列`, inputs: ownProperty(key, "a".repeat(1024 * 1024)) });
    cases.push({ label: `${key} に深さ200のネスト`, inputs: ownProperty(key, deepObject(200)) });
    cases.push({
      label: `${key} の中に __proto__ と constructor`,
      inputs: ownProperty(key, ownProperty("__proto__", { polluted: true }))
    });
  }

  // __proto__ と constructor を入力のキーそのものとして持つ
  const protoInputs = ownProperty("__proto__", { polluted: true });
  Object.defineProperty(protoInputs, "constructor", {
    value: { prototype: { polluted: true } },
    enumerable: true,
    writable: true,
    configurable: true
  });
  cases.push({ label: "__proto__ と constructor のキー", inputs: protoInputs });

  return cases;
}

/*
{
  "責務": { "startWorker": "manifest の runtime 指定で部品 worker を子プロセスとして起動し、応答を id 単位で待てるようにする" },
  "処理": [
    "runtime.command と runtime.args で子プロセスを起動する（cwd は部品ディレクトリ）",
    "stdout の Content-Length フレームを解析する",
    "request で送信し、同じ id の応答を待つ。上限時間を過ぎたら timeout として返す",
    "子プロセスが終了したら、待機中の request を exit として返す"
  ],
  "引数": {
    "manifest": "部品の manifest（runtime を持つ）",
    "dir": "部品ディレクトリの絶対パス"
  },
  "戻り値": { "worker": "{ alive, request, close } を持つオブジェクト" },
  "副作用": { "子プロセス": "起動し、close で終了する" }
}
*/
function startWorker(manifest, dir) {
  const child = spawn(manifest.runtime.command, manifest.runtime.args ?? [], {
    stdio: ["pipe", "pipe", "pipe"],
    cwd: dir
  });
  // 書き込み先が閉じた時の例外で検査全体を落とさない
  child.stdin.on("error", () => {});
  // 子プロセスが生きているか
  let alive = true;
  // 応答を待っている request（同時に 1 件だけ送る）
  let pending = null;
  let buffer = Buffer.alloc(0);
  let expected;

  /*
  {
    "責務": { "settle": "待機中の request に結果を返して登録を外す" },
    "引数": { "outcome": "{ message } か { failure } の結果" }
  }
  */
  function settle(outcome) {
    if (!pending) return;
    const waiting = pending;
    pending = null;
    clearTimeout(waiting.timer);
    waiting.resolve(outcome);
  }

  // 受信バイトを解析し、完成したフレームを待機中の request と照合する
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      if (expected === undefined) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString("ascii"));
        if (!match) {
          settle({ failure: "invalid-frame" });
          return;
        }
        buffer = buffer.subarray(end + 4);
        expected = Number(match[1]);
      }
      if (buffer.length < expected) return;
      const body = buffer.subarray(0, expected);
      buffer = buffer.subarray(expected);
      expected = undefined;
      let message;
      try {
        message = JSON.parse(body.toString("utf8"));
      } catch {
        settle({ failure: "invalid-json" });
        return;
      }
      if (pending && message.id === pending.id) settle({ message });
    }
  });

  child.on("exit", () => {
    alive = false;
    settle({ failure: "exit" });
  });

  return {
    // 生存しているか
    get alive() {
      return alive;
    },
    /*
    {
      "責務": { "request": "1 件のリクエストを送り、同じ id の応答か失敗を待つ" },
      "処理": [
        "フレームにして stdin へ書く",
        "5 秒以内に同じ id の応答が来れば { message } を返す",
        "来なければ { failure: 'timeout' } を返す"
      ],
      "引数": { "message": "送信する JSON-RPC メッセージ（id を持つ）" },
      "戻り値": { "outcome": "Promise。{ message } または { failure }" }
    }
    */
    request(message) {
      if (!alive) return Promise.resolve({ failure: "exit" });
      const body = Buffer.from(JSON.stringify(message), "utf8");
      return new Promise((resolve) => {
        const timer = setTimeout(() => settle({ failure: "timeout" }), RESPONSE_TIMEOUT_MS);
        pending = { id: message.id, resolve, timer };
        child.stdin.write(
          Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body])
        );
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
  "責務": { "judge": "応答が敵対的入力への正しい JSON-RPC 応答か判定する" },
  "処理": [
    "失敗（終了・タイムアウト・フレーム不正）なら理由を返す",
    "error を持つなら code と message を確かめる",
    "result を持つなら status が succeeded か failed であることを確かめる",
    "どちらも無ければ不正とする"
  ],
  "引数": {
    "outcome": "startWorker の request の結果",
    "id": "送ったリクエストの id"
  },
  "戻り値": { "problem": "問題の説明（問題が無ければ null）" }
}
*/
function judge(outcome, id) {
  if (outcome.failure) {
    const reasons = {
      exit: "プロセスが終了した",
      timeout: "5秒以内に応答が無い",
      "invalid-frame": "フレームの形式が不正",
      "invalid-json": "応答の JSON が不正"
    };
    return reasons[outcome.failure] ?? outcome.failure;
  }
  const message = outcome.message;
  if (message.jsonrpc !== "2.0" || message.id !== id) return "応答の jsonrpc または id が不正";
  if (message.error) {
    return typeof message.error.code === "number" && typeof message.error.message === "string"
      ? null
      : "error の形式が不正";
  }
  if (message.result && typeof message.result === "object") {
    return ["succeeded", "failed"].includes(message.result.status)
      ? null
      : "result.status が succeeded・failed 以外";
  }
  return "result も error も無い";
}

for (const name of listComponents()) {
  // 部品ごとに、全 operation へ全入力を順に送り、問題を集めて 1 件の検査にする
  test(`${name}: 全 operation に敵対的入力を送っても落ちず JSON-RPC 応答を返す`, async () => {
    const dir = join(componentsDir, name);
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    // 失敗の一覧（operation・入力の説明・問題）
    const problems = [];
    // リクエスト id の連番
    let seq = 0;
    let worker = startWorker(manifest, dir);
    // 直前に送ったケースの説明と、その結果が問題なしだったか（終了の二重記録を避けるため）
    let previous = "（最初のケース）";
    let previousOk = true;

    try {
      for (const contract of manifest.contracts) {
        for (const operation of contract.operations) {
          for (const kase of buildCases(operation)) {
            // 問題なしだった直後にプロセスが終了していたら、その旨を記録して起動し直す
            if (!worker.alive) {
              if (previousOk) problems.push(`${previous}: 前のケースの後にプロセスが終了していた`);
              worker.close();
              worker = startWorker(manifest, dir);
            }
            seq += 1;
            const id = seq;
            const outcome = await worker.request({
              jsonrpc: "2.0",
              id,
              method: "component.invoke",
              params: {
                request: {
                  schema_version: "0.1",
                  kind: "operation-request",
                  operation_id: "op-adversarial-" + id,
                  operation: operation.name,
                  inputs: kase.inputs
                }
              }
            });
            const problem = judge(outcome, id);
            if (problem) problems.push(`${operation.name} / ${kase.label}: ${problem}`);
            previous = `${operation.name} / ${kase.label}`;
            previousOk = problem === null;
          }
        }
      }
    } finally {
      worker.close();
    }

    assert.deepEqual(problems, [], `${name} で問題が見つかった:\n${problems.join("\n")}`);
  });
}
