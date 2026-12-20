import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { normalize_responses } from "../network-response-normalizer.mjs";

// 部品ディレクトリの絶対パス（このファイルは test/ の下にある）
const componentDir = join(dirname(fileURLToPath(import.meta.url)), "..");
// パッケージの validateComponentManifest を読む先（ビルド済みの dist）
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");

/*
{
  "責務": "テスト用に文字列を base64 の記録へ変換する",
  "処理": [ "UTF-8 の文字列を base64 にする" ],
  "引数": { "text": "本文の文字列" },
  "戻り値": "base64 文字列"
}
*/
function b64(text) {
  return Buffer.from(text, "utf8").toString("base64");
}

/*
{
  "責務": "テスト用に応答記録を組み立てる",
  "処理": [ "既定値に上書き値を重ねたオブジェクトを返す" ],
  "引数": { "over": "上書きする項目" },
  "戻り値": "応答記録のオブジェクト"
}
*/
function rec(over) {
  return { url: "https://example.test/api", method: "GET", status: 200, content_type: "application/json", body_base64: b64("{}"), ...over };
}

test("application/json の応答を json として値を取り出す", () => {
  const r = normalize_responses([rec({ body_base64: b64('{"items":[1,2]}') })]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.responses, [
    { kind: "json", url: "https://example.test/api", status: 200, value: { items: [1, 2] } }
  ]);
  assert.deepEqual(r.excluded, []);
});

test("+json や charset 付きの Content-Type も JSON として扱う", () => {
  const r = normalize_responses([
    rec({ content_type: "application/vnd.api+json; charset=utf-8", body_base64: b64('{"a":1}') }),
    rec({ content_type: "Application/JSON", url: "https://example.test/b", body_base64: b64('{"b":2}') })
  ]);
  assert.equal(r.responses.length, 2);
  assert.deepEqual(r.responses[0].value, { a: 1 });
  assert.deepEqual(r.responses[1].value, { b: 2 });
});

test("POST の JSON 本文に query があれば graphql として operationName と variables を取り出す", () => {
  const body = { query: "query Q($id: ID!) { node(id: $id) { id } }", operationName: "Q", variables: { id: "7" } };
  const r = normalize_responses([
    rec({ method: "POST", url: "https://example.test/graphql", body_base64: b64(JSON.stringify(body)) })
  ]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.responses, [
    {
      kind: "graphql",
      url: "https://example.test/graphql",
      status: 200,
      value: { operationName: "Q", variables: { id: "7" } }
    }
  ]);
});

test("GraphQL の operationName と variables が無ければ null を入れる", () => {
  const r = normalize_responses([
    rec({ method: "post", body_base64: b64('{"query":"{ viewer { id } }"}') })
  ]);
  assert.deepEqual(r.responses[0].value, { operationName: null, variables: null });
  assert.equal(r.responses[0].kind, "graphql");
});

test("GET で query を持つ JSON は graphql ではなく json として扱う", () => {
  const r = normalize_responses([rec({ method: "GET", body_base64: b64('{"query":"x"}') })]);
  assert.equal(r.responses[0].kind, "json");
  assert.deepEqual(r.responses[0].value, { query: "x" });
});

test("壊れた JSON は INVALID_JSON で excluded に入り、全体は成功のまま", () => {
  const r = normalize_responses([
    rec({ url: "https://example.test/bad", body_base64: b64('{"bad":') }),
    rec({ url: "https://example.test/ok", body_base64: b64('{"n":2}') })
  ]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.responses, [{ kind: "json", url: "https://example.test/ok", status: 200, value: { n: 2 } }]);
  assert.deepEqual(r.excluded, [
    { url: "https://example.test/bad", method: "GET", status: 200, reason: "INVALID_JSON" }
  ]);
});

test("2xx 以外のステータスは NON_2XX_STATUS で除外する", () => {
  const r = normalize_responses([
    rec({ status: 404, body_base64: b64('{"e":1}') }),
    rec({ status: 500, body_base64: b64('{"e":1}') }),
    rec({ status: 301, body_base64: b64('{"e":1}') })
  ]);
  assert.deepEqual(r.responses, []);
  assert.deepEqual(r.excluded.map((x) => [x.status, x.reason]), [
    [404, "NON_2XX_STATUS"],
    [500, "NON_2XX_STATUS"],
    [301, "NON_2XX_STATUS"]
  ]);
});

test("2xx の空本文は JSON として解析できず INVALID_JSON になる", () => {
  const r = normalize_responses([rec({ status: 204, body_base64: b64("") })]);
  assert.deepEqual(r.responses, []);
  assert.equal(r.excluded[0].reason, "INVALID_JSON");
});

test("1MiB を超える応答は BODY_TOO_LARGE で除外し、ちょうど 1MiB は残す", () => {
  const limit = 1024 * 1024;
  const over = Buffer.alloc(limit + 1, 0x20);
  const exact = Buffer.alloc(limit, 0x20);
  over.write("1", 0);
  exact.write("1", 0);
  const r = normalize_responses([
    rec({ url: "https://example.test/over", body_base64: over.toString("base64") }),
    rec({ url: "https://example.test/exact", body_base64: exact.toString("base64") })
  ]);
  assert.deepEqual(r.excluded, [
    { url: "https://example.test/over", method: "GET", status: 200, reason: "BODY_TOO_LARGE" }
  ]);
  assert.equal(r.responses.length, 1);
  assert.equal(r.responses[0].url, "https://example.test/exact");
});

test("JSON でも GraphQL でもない Content-Type は応答にも除外にも入れない", () => {
  const r = normalize_responses([rec({ content_type: "text/html", body_base64: b64("<html>") })]);
  assert.deepEqual(r.responses, []);
  assert.deepEqual(r.excluded, []);
});

test("入力が配列でなければ INVALID_RECORDS で失敗する", () => {
  const r = normalize_responses({});
  assert.deepEqual(r, { ok: false, reason: "INVALID_RECORDS" });
});

test("記録の形が不正なものは INVALID_RECORD で除外する", () => {
  const r = normalize_responses([null, { url: "u", status: 200, body_base64: 5 }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.excluded.map((x) => x.reason), ["INVALID_RECORD", "INVALID_RECORD"]);
});

test("manifest は validateComponentManifest で ok、operation は normalize_responses", async () => {
  const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const v = validateComponentManifest(manifest);
  assert.equal(v.ok, true, JSON.stringify(v.errors ?? v));
  assert.equal(manifest.contracts[0].operations[0].name, "normalize_responses");
  assert.equal(manifest.contracts[0].id, "open-scraping.network-response-normalizer/v1");
});

test("worker が normalize_responses を responses と excluded で応答する", async () => {
  const child = spawn(process.execPath, ["worker.mjs"], { cwd: componentDir, stdio: ["pipe", "pipe", "pipe"] });
  try {
    const records = [
      rec({ body_base64: b64('{"k":"v"}') }),
      rec({ status: 500, body_base64: b64("{}") })
    ];
    const message = {
      jsonrpc: "2.0",
      id: 1,
      method: "component.invoke",
      params: { request: { operation_id: "op-1", operation: "normalize_responses", inputs: { records } } }
    };
    const body = Buffer.from(JSON.stringify(message), "utf8");
    child.stdin.write(Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body]));
    const text = await new Promise((resolvePromise, reject) => {
      let out = Buffer.alloc(0);
      const timer = setTimeout(() => reject(new Error("応答タイムアウト")), 5000);
      child.stdout.on("data", (chunk) => {
        out = Buffer.concat([out, chunk]);
        const end = out.indexOf("\r\n\r\n");
        if (end < 0) return;
        const length = Number(/Content-Length:\s*(\d+)/i.exec(out.subarray(0, end).toString("ascii"))[1]);
        if (out.length - end - 4 < length) return;
        clearTimeout(timer);
        resolvePromise(out.subarray(end + 4, end + 4 + length).toString("utf8"));
      });
    });
    const response = JSON.parse(text);
    assert.equal(response.result.status, "succeeded");
    assert.deepEqual(response.result.outputs.responses, [
      { kind: "json", url: "https://example.test/api", status: 200, value: { k: "v" } }
    ]);
    assert.equal(response.result.outputs.excluded[0].reason, "NON_2XX_STATUS");
  } finally {
    child.kill();
  }
});
