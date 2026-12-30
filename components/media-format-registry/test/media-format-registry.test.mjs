import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { validateComponentManifest } from "../../../packages/contracts/dist/index.js";
import { MEDIA_FORMATS, classifyMedia } from "../media-format-registry.mjs";

// 部品ディレクトリの絶対パス（このファイルは test/ の直下にある）
const componentDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const cand = (over = {}) => ({
  url: "https://example.com/videos/clip.mp4",
  mime: "video/mp4",
  extension: "mp4",
  codecs: "avc1.640028,mp4a.40.2",
  ...over
});

test("対応形式の表は定数として凍結されている", () => {
  assert.equal(Object.isFrozen(MEDIA_FORMATS), true);
  assert.deepEqual(Object.keys(MEDIA_FORMATS).sort(), ["dash", "hls", "mkv", "mov", "mp4", "webm"]);
  assert.equal(MEDIA_FORMATS.hls.data_kind, "media-stream-manifest");
  assert.equal(MEDIA_FORMATS.mp4.data_kind, "video-file");
});

test("MP4 / H.264 / AAC は対応", () => {
  const r = classifyMedia(cand());
  assert.deepEqual(r, { format: "mp4", supported: true, data_kind: "video-file", reason: "supported", mismatch: false });
});

test("WebM / VP9 / Opus は対応、H.264 を含む WebM は unsupported-codec", () => {
  const ok = classifyMedia({ url: "https://e.com/a.webm", mime: "video/webm", codecs: "vp09.00.10.08,opus" });
  assert.equal(ok.format, "webm");
  assert.equal(ok.supported, true);
  const ng = classifyMedia({ url: "https://e.com/a.webm", mime: "video/webm", codecs: "avc1.42E01E,opus" });
  assert.equal(ng.supported, false);
  assert.equal(ng.reason, "unsupported-codec");
});

test("MOV と MKV は拡張子・mime のどちらでも判定できる", () => {
  const mov = classifyMedia({ url: "https://e.com/a.MOV", mime: "video/quicktime" });
  assert.deepEqual([mov.format, mov.supported, mov.reason], ["mov", true, "supported"]);
  const mkv = classifyMedia({ url: "https://e.com/a.mkv", mime: "video/x-matroska", codecs: ["vp9", "opus"] });
  assert.deepEqual([mkv.format, mkv.supported], ["mkv", true]);
});

test("m4v は mp4 として扱う", () => {
  assert.equal(classifyMedia({ url: "https://e.com/a.m4v", mime: "video/mp4" }).format, "mp4");
});

test("HLS（.m3u8）と DASH（.mpd）は media-stream-manifest", () => {
  const hls = classifyMedia({ url: "https://e.com/live/index.m3u8", mime: "application/vnd.apple.mpegurl" });
  assert.deepEqual([hls.format, hls.data_kind, hls.supported], ["hls", "media-stream-manifest", true]);
  const dash = classifyMedia({ url: "https://e.com/live/manifest.mpd", mime: "application/dash+xml" });
  assert.deepEqual([dash.format, dash.data_kind, dash.supported], ["dash", "media-stream-manifest", true]);
  assert.equal(classifyMedia({ url: "https://e.com/x.m3u8", mime: "application/x-mpegurl" }).format, "hls");
});

test("Widevine・PlayReady の codecs・key_system は drm-out-of-scope", () => {
  const a = classifyMedia(cand({ codecs: "avc1.640028, mp4a.40.2, widevine" }));
  assert.deepEqual([a.supported, a.reason], [false, "drm-out-of-scope"]);
  const b = classifyMedia(cand({ key_system: "com.microsoft.playready" }));
  assert.deepEqual([b.supported, b.reason], [false, "drm-out-of-scope"]);
  const c = classifyMedia({ url: "https://e.com/a.mpd", mime: "application/dash+xml", key_system: "com.widevine.alpha" });
  assert.deepEqual([c.format, c.supported, c.reason], ["dash", false, "drm-out-of-scope"]);
});

test("URL の拡張子と mime が食い違えば mismatch で対応外", () => {
  const r = classifyMedia({ url: "https://e.com/a.mp4", mime: "video/webm" });
  assert.deepEqual(r, { format: "unknown", supported: false, data_kind: null, reason: "mismatch", mismatch: true });
});

test("extension 欄と URL の拡張子が食い違っても mismatch", () => {
  const r = classifyMedia({ url: "https://e.com/a.mp4", mime: "video/mp4", extension: ".webm" });
  assert.equal(r.mismatch, true);
  assert.equal(r.reason, "mismatch");
});

test("拡張子が無くても mime だけで形式を決める", () => {
  const r = classifyMedia({ url: "https://e.com/watch?id=1", mime: "video/mp4; codecs=avc1" });
  assert.deepEqual([r.format, r.supported, r.mismatch], ["mp4", true, false]);
});

test("クエリや fragment を除いて拡張子を判定する", () => {
  assert.equal(classifyMedia({ url: "/v/a.webm?x=1#t", mime: "" }).format, "webm");
});

test("未知の拡張子と mime は unsupported-format で data_kind は null", () => {
  const r = classifyMedia({ url: "https://e.com/a.avi", mime: "video/x-msvideo" });
  assert.deepEqual(r, { format: "unknown", supported: false, data_kind: null, reason: "unsupported-format", mismatch: false });
});

test("対応表に無い mime だけの食い違いは mismatch としない", () => {
  const r = classifyMedia({ url: "https://e.com/a.mp4", mime: "application/octet-stream" });
  assert.equal(r.format, "mp4");
  assert.equal(r.mismatch, false);
  assert.equal(r.supported, true);
});

test("codecs が配列でも判定し、未知のコーデックは unsupported-codec", () => {
  assert.equal(classifyMedia(cand({ codecs: ["h264", "aac"] })).supported, true);
  const r = classifyMedia(cand({ codecs: ["hvc1.1.6.L93", "mp4a.40.2"] }));
  assert.equal(r.reason, "unsupported-codec");
});

test("codecs が無ければコーデックは判定しない", () => {
  assert.equal(classifyMedia(cand({ codecs: undefined })).supported, true);
});

test("candidate がオブジェクトでなければ TypeError", () => {
  for (const v of [null, "x", 1, [], undefined]) {
    assert.throws(() => classifyMedia(v), TypeError);
  }
});

test("manifest は標準契約で ok になる", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  const check = validateComponentManifest(manifest);
  assert.equal(check.ok, true, JSON.stringify(check.diagnostics));
  assert.equal(manifest.permissions.length, 0);
  assert.equal(manifest.contracts[0].operations[0].name, "classify_media");
});

test("worker は classify_media を JSON-RPC で処理する", async () => {
  const frame = (msg) => {
    const body = Buffer.from(JSON.stringify(msg), "utf8");
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
  };
  const child = spawn(process.execPath, [join(componentDir, "worker.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
  let out = Buffer.alloc(0);
  child.stdout.on("data", (chunk) => {
    out = Buffer.concat([out, chunk]);
  });
  child.stdin.write(frame({ jsonrpc: "2.0", id: 1, method: "component.initialize", params: { component_id: "open-scraping.media-format-registry", implementation_version: "0.1.0" } }));
  child.stdin.write(frame({
    jsonrpc: "2.0",
    id: 2,
    method: "component.invoke",
    params: { request: { operation_id: "op-1", operation: "classify_media", inputs: { candidate: { url: "https://e.com/a.m3u8", mime: "application/x-mpegurl" } } } }
  }));
  child.stdin.end();
  await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });

  // 出力は Content-Length フレームの連続。本文を順に取り出す
  const bodies = [];
  let rest = out;
  while (rest.length > 0) {
    const headerEnd = rest.indexOf("\r\n\r\n");
    const length = Number(/Content-Length: (\d+)/.exec(rest.subarray(0, headerEnd).toString("ascii"))[1]);
    bodies.push(JSON.parse(rest.subarray(headerEnd + 4, headerEnd + 4 + length).toString("utf8")));
    rest = rest.subarray(headerEnd + 4 + length);
  }
  assert.equal(bodies.length, 2);
  const result = bodies[1].result;
  assert.equal(result.status, "succeeded");
  assert.deepEqual(result.outputs.classification, {
    format: "hls",
    supported: true,
    data_kind: "media-stream-manifest",
    reason: "supported",
    mismatch: false
  });
});
