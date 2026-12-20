import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSearchResults } from "../search-result-parser.mjs";

// 部品ディレクトリ（このファイルは components/search-result-parser/test/ にある）
const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 契約パッケージのビルド成果物（warc-reader のテストと同じ参照先）
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");

/*
{
  "責務": { "loadFixture": "test/fixtures の合成 HTML を読み込む（テスト用）" },
  "引数": { "name": "エンジン名（拡張子を除く）" },
  "戻り値": { "html": "HTML 文字列" }
}
*/
function loadFixture(name) {
  return readFileSync(resolve(componentDir, "test", "fixtures", name + ".html"), "utf8");
}

/*
{
  "責務": { "pickUrls": "結果配列から url だけを順に取り出す（テスト用）" },
  "引数": { "results": "parseSearchResults の results" },
  "戻り値": { "urls": "url の配列" }
}
*/
function pickUrls(results) {
  return results.map((r) => r.url);
}

test("duckduckgo: uddg を展開し、相対の転送を解決し、内部リンクと javascript を除外する", () => {
  const r = parseSearchResults("duckduckgo", loadFixture("duckduckgo"));
  assert.equal(r.ok, true);
  assert.deepEqual(pickUrls(r.results), [
    "https://example.com/a?x=1&y=2",
    "https://example.org/direct",
    "https://example.net/rel"
  ]);
  assert.deepEqual(r.results.map((x) => x.rank), [1, 2, 3]);
  assert.equal(r.results[0].title, "Example One");
  assert.equal(r.results[0].snippet, "First & snippet text.");
  assert.equal(r.results[1].title, "Direct <Two>");
  assert.equal(r.results[1].snippet, "Second snippet.");
  assert.deepEqual(r.warnings, []);
});

test("duckduckgo: 広告ブロック（result--ad）は結果に含めない", () => {
  const r = parseSearchResults("duckduckgo", loadFixture("duckduckgo"));
  assert.equal(r.results.some((x) => x.url.includes("ad.example.net")), false);
});

test("bing: ck 転送の a1 base64url を復号し、http 以外を除外する", () => {
  const r = parseSearchResults("bing", loadFixture("bing"));
  assert.equal(r.ok, true);
  assert.deepEqual(pickUrls(r.results), ["https://example.com/bing", "https://example.net/two"]);
  assert.equal(r.results[0].title, 'Bing "Result" One');
  assert.equal(r.results[0].snippet, "Bing snippet one.");
  assert.equal(r.results[1].rank, 2);
});

test("google: /url の q を展開し、q が無い・内部リンクは除外する", () => {
  const r = parseSearchResults("google", loadFixture("google"));
  assert.equal(r.ok, true);
  assert.deepEqual(pickUrls(r.results), ["https://example.com/google-one", "https://example.org/google-two"]);
  assert.equal(r.results[0].title, "Google One");
  assert.equal(r.results[0].snippet, "Google snippet one with & ampersand.");
  assert.equal(r.results[1].snippet, "Second google snippet.");
});

test("yahoo: RU の宛先を復元し、RU が無い・検索エンジン自身のリンクを除外する", () => {
  const r = parseSearchResults("yahoo", loadFixture("yahoo"));
  assert.equal(r.ok, true);
  assert.deepEqual(pickUrls(r.results), ["https://example.com/yahoo-one", "https://example.net/yahoo-two"]);
  assert.equal(r.results[0].title, "Yahoo One");
  assert.equal(r.results[0].snippet, "Yahoo snippet one.");
  assert.equal(r.results[1].snippet, "Yahoo snippet two.");
});

test("結果が0件なら成功で空配列、warnings に仕様変更の可能性を書く（全エンジン）", () => {
  for (const engine of ["duckduckgo", "bing", "google", "yahoo"]) {
    const r = parseSearchResults(engine, "<html><body><p>no results</p></body></html>");
    assert.equal(r.ok, true, engine);
    assert.deepEqual(r.results, [], engine);
    assert.equal(r.warnings.length, 1, engine);
    assert.match(r.warnings[0], /NO_RESULTS/);
  }
});

test("未知の engine は UNKNOWN_ENGINE（prototype 名を含む）", () => {
  assert.deepEqual(parseSearchResults("altavista", "<html></html>"), { ok: false, reason: "UNKNOWN_ENGINE" });
  assert.equal(parseSearchResults("__proto__", "").reason, "UNKNOWN_ENGINE");
  assert.equal(parseSearchResults("constructor", "").reason, "UNKNOWN_ENGINE");
});

test("html が文字列でなければ INVALID_HTML", () => {
  assert.deepEqual(parseSearchResults("bing", null), { ok: false, reason: "INVALID_HTML" });
});

test("manifest は validateComponentManifest で ok、operation は parse_results", async () => {
  const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const v = validateComponentManifest(manifest);
  assert.equal(v.ok, true, JSON.stringify(v.errors ?? v));
  assert.equal(manifest.contracts[0].operations[0].name, "parse_results");
  assert.equal(manifest.contracts[0].id, "open-scraping.search-result-parser/v1");
});

/*
{
  "責務": { "callWorker": "worker.mjs を子プロセスで起動し、1 件の invoke の応答を受け取る（テスト用）" },
  "処理": [
    "Content-Length フレームで invoke を書き込み、stdin を閉じる",
    "stdout のフレームを順に読み、id が 1 の応答を返す"
  ],
  "引数": { "request": "component.invoke の params.request" },
  "戻り値": { "response": "JSON-RPC の応答オブジェクト（Promise）" }
}
*/
function callWorker(request) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [resolve(componentDir, "worker.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("error", reject);
    child.on("close", () => {
      const buf = Buffer.concat(chunks);
      let offset = 0;
      while (offset < buf.length) {
        const headerEnd = buf.indexOf("\r\n\r\n", offset);
        if (headerEnd < 0) break;
        const length = Number(/Content-Length:\s*(\d+)/i.exec(buf.subarray(offset, headerEnd).toString("ascii"))[1]);
        const body = JSON.parse(buf.subarray(headerEnd + 4, headerEnd + 4 + length).toString("utf8"));
        offset = headerEnd + 4 + length;
        if (body.id === 1) return resolvePromise(body);
      }
      reject(new Error("no response for id 1"));
    });
    const frame = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "component.invoke", params: { request } });
    child.stdin.end("Content-Length: " + Buffer.byteLength(frame, "utf8") + "\r\n\r\n" + frame);
  });
}

test("worker: parse_results が results と warnings を返し、不正な engine は failed", async () => {
  const ok = await callWorker({
    operation_id: "op-1",
    operation: "parse_results",
    inputs: { engine: "bing", html: loadFixture("bing") }
  });
  assert.equal(ok.result.status, "succeeded");
  assert.equal(ok.result.outputs.result.results.length, 2);
  assert.deepEqual(ok.result.outputs.result.warnings, []);

  const ng = await callWorker({
    operation_id: "op-2",
    operation: "parse_results",
    inputs: { engine: "nope", html: "" }
  });
  assert.equal(ng.result.status, "failed");
  assert.equal(ng.result.error.code, "UNKNOWN_ENGINE");
});
