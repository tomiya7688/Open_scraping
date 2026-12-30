import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { classifyImages } from "../image-candidate-classifier.mjs";

// 部品ディレクトリの絶対パス（このファイルは test/ の直下にある）
const componentDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const cand = (over = {}) => ({
  url: "https://example.com/images/photo.jpg",
  width: 1200,
  height: 900,
  mime: "image/jpeg",
  source_kind: "img",
  is_derivative: false,
  ...over
});

const roleOf = (candidates) => classifyImages(candidates).classified.map((c) => c.role);

test("大きく派生でない画像は original", () => {
  assert.deepEqual(roleOf([cand()]), ["original"]);
});

test("is_derivative が真なら寸法が大きくても preview", () => {
  assert.deepEqual(roleOf([cand({ is_derivative: true })]), ["preview"]);
});

test("is_derivative が true 以外の真値は派生とみなさない", () => {
  assert.deepEqual(roleOf([cand({ is_derivative: "true" })]), ["original"]);
});

test("最長辺が小さい画像は preview", () => {
  assert.deepEqual(roleOf([cand({ width: 300, height: 200 })]), ["preview"]);
});

test("一辺が 32px 以下ならアイコン、33px は icon ではない", () => {
  assert.deepEqual(roleOf([cand({ width: 32, height: 500 })]), ["icon"]);
  assert.deepEqual(roleOf([cand({ width: 500, height: 32 })]), ["icon"]);
  assert.deepEqual(roleOf([cand({ width: 33, height: 33 })]), ["preview"]);
});

test("アイコン寸法はプレビュー条件より優先する", () => {
  assert.deepEqual(roleOf([cand({ width: 16, height: 16, is_derivative: true })]), ["icon"]);
});

test("寸法が正の整数でなければ unknown", () => {
  const bad = [0, -5, 1.5, "100", null, undefined, Number.NaN, Number.POSITIVE_INFINITY];
  for (const v of bad) {
    assert.equal(roleOf([cand({ width: v })])[0], "unknown", `width=${String(v)}`);
    assert.equal(roleOf([cand({ height: v })])[0], "unknown", `height=${String(v)}`);
  }
});

test("寸法不明でも候補は除外せず、他のフィールドを残す", () => {
  const input = cand({ width: undefined, height: undefined, is_derivative: true });
  const r = classifyImages([input]);
  assert.equal(r.classified.length, 1);
  assert.equal(r.classified[0].role, "unknown");
  assert.equal(r.classified[0].url, input.url);
  assert.equal(r.classified[0].source_kind, "img");
});

test("MIME と拡張子が食い違えば mismatch 警告", () => {
  const r = classifyImages([cand({ url: "https://e.com/a.png", mime: "image/jpeg" })]);
  assert.deepEqual(r.classified[0].warnings, ["mime_extension_mismatch"]);
});

test("MIME と拡張子が一致すれば警告なし、大文字やパラメータは正規化", () => {
  const r = classifyImages([
    cand({ url: "https://e.com/a.JPG", mime: "image/jpeg" }),
    cand({ url: "https://e.com/b.jpeg", mime: "IMAGE/JPEG; charset=binary" }),
    cand({ url: "https://e.com/c.svg?x=1#frag", mime: "image/svg+xml" })
  ]);
  assert.deepEqual(r.classified.map((c) => c.warnings), [[], [], []]);
});

test("拡張子が無い、対応表に無い、MIME が無い場合は警告しない", () => {
  const r = classifyImages([
    cand({ url: "https://e.com/image", mime: "image/png" }),
    cand({ url: "https://e.com/a.tiff", mime: "image/jpeg" }),
    cand({ url: "https://e.com/a.png", mime: "" }),
    cand({ url: "https://e.com/a.png", mime: undefined })
  ]);
  assert.deepEqual(r.classified.map((c) => c.warnings), [[], [], [], []]);
});

test("相対 URL でもクエリを除いて拡張子を判定する", () => {
  const r = classifyImages([cand({ url: "/img/a.gif?size=2", mime: "image/webp" })]);
  assert.deepEqual(r.classified[0].warnings, ["mime_extension_mismatch"]);
});

test("件数と入力順は保たれ、各要素は元の候補を含む", () => {
  const input = [cand({ url: "https://e.com/1.png" }), cand({ width: 16 }), cand({ width: 0 })];
  const r = classifyImages(input);
  assert.equal(r.classified.length, input.length);
  assert.deepEqual(r.classified.map((c) => c.url), input.map((c) => c.url));
  assert.deepEqual(r.classified.map((c) => c.role), ["original", "icon", "unknown"]);
});

test("入力は書き換えない", () => {
  const input = [cand()];
  const snapshot = JSON.stringify(input);
  classifyImages(input);
  assert.equal(JSON.stringify(input), snapshot);
});

test("candidates が配列でない、または要素がオブジェクトでなければ TypeError", () => {
  assert.throws(() => classifyImages("x"), TypeError);
  assert.throws(() => classifyImages(undefined), TypeError);
  assert.throws(() => classifyImages([null]), TypeError);
  assert.throws(() => classifyImages([[]]), TypeError);
});

test("worker.mjs が classify_images を JSON-RPC で応答する", async () => {
  const child = spawn(process.execPath, ["worker.mjs"], { cwd: componentDir, stdio: ["pipe", "pipe", "pipe"] });
  let out = Buffer.alloc(0);
  child.stdout.on("data", (chunk) => {
    out = Buffer.concat([out, chunk]);
  });
  // フレームを送る（Content-Length 付き）
  const send = (message) => {
    const body = Buffer.from(JSON.stringify(message), "utf8");
    child.stdin.write(Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body]));
  };
  send({
    jsonrpc: "2.0",
    id: 2,
    method: "component.invoke",
    params: {
      request: {
        operation_id: "op-1",
        operation: "classify_images",
        inputs: { candidates: [cand({ width: 16, height: 16 })] }
      }
    }
  });
  // 応答が揃うまで待つ（上限 5 秒）
  const deadline = Date.now() + 5000;
  while (!out.toString("utf8").includes("}") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  child.stdin.end();
  child.kill();
  const text = out.toString("utf8");
  const body = JSON.parse(text.slice(text.indexOf("{")));
  assert.equal(body.result.status, "succeeded");
  assert.equal(body.result.outputs.classified[0].role, "icon");
});
