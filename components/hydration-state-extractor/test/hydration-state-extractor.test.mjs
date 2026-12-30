import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractHydrationStates } from "../hydration-state-extractor.mjs";

// 部品ディレクトリの絶対パス（このファイルは test/ の下にある）
const componentDir = join(dirname(fileURLToPath(import.meta.url)), "..");

test("__NEXT_DATA__ を next_data として取り出す", () => {
  const html = '<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"id":1}}}</script>';
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, [
    { source_kind: "next_data", locator: "__NEXT_DATA__", value: { props: { pageProps: { id: 1 } } } }
  ]);
  assert.deepEqual(r.errors, []);
});

test("window.__INITIAL_STATE__ と window.__NUXT__ を JSON として取り出す", () => {
  const html = "<script>window.__INITIAL_STATE__ = {\"a\":1,\"b\":[1,2]};</script>" +
    "<script>window.__NUXT__ = [{\"c\":true}];</script>";
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, [
    { source_kind: "window_assignment", locator: "__INITIAL_STATE__", value: { a: 1, b: [1, 2] } },
    { source_kind: "window_assignment", locator: "__NUXT__", value: [{ c: true }] }
  ]);
});

test("未知の window 変数は無視する", () => {
  const html = "<script>window.__UNKNOWN__ = {\"x\":1};</script>";
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, []);
  assert.deepEqual(r.errors, []);
});

test("JSON として解釈できない右辺（関数呼び出し）は記録しない", () => {
  const html = "<script>window.__NUXT__ = (function(){ return {}; })();</script>";
  const r = extractHydrationStates(html);
  assert.deepEqual(r.states, []);
  assert.deepEqual(r.errors, []);
});

test("壊れた application/json は reason 付きで errors に入り、全体は成功のまま", () => {
  const html = '<script id="__NEXT_DATA__" type="application/json">{bad</script>' +
    '<script type="application/json" id="ok">{"n":2}</script>';
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, [{ source_kind: "application_json", locator: "ok", value: { n: 2 } }]);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].source_kind, "next_data");
  assert.equal(r.errors[0].locator, "__NEXT_DATA__");
  assert.match(r.errors[0].reason, /JSON\.parse 失敗/);
});

test("壊れた window 代入は errors に入り、後続の正しい代入は取り出す", () => {
  const html = "<script>window.__INITIAL_STATE__ = {\"a\": ;</script>" +
    "<script>window.__NUXT__ = {\"b\":1};</script>";
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, [{ source_kind: "window_assignment", locator: "__NUXT__", value: { b: 1 } }]);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].locator, "__INITIAL_STATE__");
});

test("終端の無い window 代入は reason 付きで errors に入る", () => {
  const html = "<script>window.__NUXT__ = {\"a\":1</script>";
  const r = extractHydrationStates(html);
  assert.deepEqual(r.states, []);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].reason, "値の終端が見つかりません");
});

test("複数ブロックは文書順に並び、id の無い application/json は script 番号で場所を示す", () => {
  const html = '<script type="application/json">{"first":1}</script>' +
    "<p>x</p>" +
    "<script>window.__NUXT__ = {\"second\":2};</script>" +
    '<script type="application/json" id="third">{"third":3}</script>';
  const r = extractHydrationStates(html);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states, [
    { source_kind: "application_json", locator: "script[0]", value: { first: 1 } },
    { source_kind: "window_assignment", locator: "__NUXT__", value: { second: 2 } },
    { source_kind: "application_json", locator: "third", value: { third: 3 } }
  ]);
});

test("文字列の中の括弧や代入風の文字列を誤認しない", () => {
  const html = "<script>window.__INITIAL_STATE__ = {\"s\":\"} window.__NUXT__ = [\\\"x\\\"]\",\"t\":[\"{\"]};</script>";
  const r = extractHydrationStates(html);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.states, [
    {
      source_kind: "window_assignment",
      locator: "__INITIAL_STATE__",
      value: { s: "} window.__NUXT__ = [\"x\"]", t: ["{"] }
    }
  ]);
});

test("application/ld+json と通常の script は対象外", () => {
  const html = '<script type="application/ld+json">{"@type":"Product"}</script>' +
    '<script type="text/javascript">var a = 1;</script>';
  const r = extractHydrationStates(html);
  assert.deepEqual(r.states, []);
  assert.deepEqual(r.errors, []);
});

test("html が文字列でなければ失敗", () => {
  const r = extractHydrationStates(null);
  assert.equal(r.ok, false);
  assert.ok(r.reason);
});

test("worker が extract_hydration_states を states と errors で応答する", async () => {
  const child = spawn(process.execPath, ["worker.mjs"], { cwd: componentDir, stdio: ["pipe", "pipe", "pipe"] });
  try {
    const html = '<script id="__NEXT_DATA__" type="application/json">{"k":"v"}</script>' +
      '<script type="application/json">{broken</script>';
    const message = {
      jsonrpc: "2.0",
      id: 1,
      method: "component.invoke",
      params: { request: { operation_id: "op-1", operation: "extract_hydration_states", inputs: { html } } }
    };
    const body = Buffer.from(JSON.stringify(message), "utf8");
    child.stdin.write(Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body]));
    const text = await new Promise((resolve, reject) => {
      let out = Buffer.alloc(0);
      const timer = setTimeout(() => reject(new Error("応答タイムアウト")), 5000);
      child.stdout.on("data", (chunk) => {
        out = Buffer.concat([out, chunk]);
        const end = out.indexOf("\r\n\r\n");
        if (end < 0) return;
        const length = Number(/Content-Length:\s*(\d+)/i.exec(out.subarray(0, end).toString("ascii"))[1]);
        if (out.length - end - 4 < length) return;
        clearTimeout(timer);
        resolve(out.subarray(end + 4, end + 4 + length).toString("utf8"));
      });
    });
    const response = JSON.parse(text);
    assert.equal(response.result.status, "succeeded");
    assert.deepEqual(response.result.outputs.states, [
      { source_kind: "next_data", locator: "__NEXT_DATA__", value: { k: "v" } }
    ]);
    assert.equal(response.result.outputs.errors.length, 1);
  } finally {
    child.kill();
  }
});
