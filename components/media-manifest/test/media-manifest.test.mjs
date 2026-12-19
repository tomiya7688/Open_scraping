import assert from "node:assert/strict";
import test from "node:test";

import { parseDashRepresentations, parseHls } from "../media-manifest.mjs";

const MASTER = [
  "#EXTM3U",
  "#EXT-X-STREAM-INF:BANDWIDTH=640000,RESOLUTION=640x360",
  "low/index.m3u8",
  "#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=\"1280x720\"",
  "high/index.m3u8"
].join("\n");

const MEDIA = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:10",
  "#EXTINF:9.5,",
  "seg1.ts",
  "#EXTINF:10,",
  "seg2.ts",
  "#EXT-X-ENDLIST"
].join("\n");

test("マスタープレイリストからvariantを抽出する", () => {
  const r = parseHls(MASTER);
  assert.equal(r.ok, true);
  assert.equal(r.type, "master");
  assert.deepEqual(r.variants, [
    { bandwidth: 640000, resolution: "640x360", uri: "low/index.m3u8" },
    { bandwidth: 1280000, resolution: "1280x720", uri: "high/index.m3u8" }
  ]);
});

test("メディアプレイリストからsegmentと合計秒を抽出する", () => {
  const r = parseHls(MEDIA);
  assert.equal(r.ok, true);
  assert.equal(r.type, "media");
  assert.deepEqual(r.segments, [
    { duration: 9.5, uri: "seg1.ts" },
    { duration: 10, uri: "seg2.ts" }
  ]);
  assert.equal(r.total_duration, 19.5);
});

test("METHOD=NONE の鍵は暗号化扱いにしない", () => {
  const r = parseHls(MEDIA.replace("#EXT-X-VERSION:3", "#EXT-X-KEY:METHOD=NONE"));
  assert.equal(r.ok, true);
});

test("METHOD が NONE 以外なら encrypted", () => {
  const text = MEDIA.replace("#EXT-X-VERSION:3", "#EXT-X-KEY:METHOD=AES-128,URI=\"k.bin\"");
  assert.deepEqual(parseHls(text), { ok: false, reason: "encrypted" });
});

test("#EXTM3U で始まらないHLSは invalid_manifest", () => {
  assert.deepEqual(parseHls("#EXTINF:1,\na.ts"), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseHls(""), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseHls(null), { ok: false, reason: "invalid_manifest" });
});

test("URIの無いSTREAM-INFやEXTINFの無いURIは invalid_manifest", () => {
  assert.deepEqual(parseHls("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1"), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseHls("#EXTM3U\nseg.ts"), { ok: false, reason: "invalid_manifest" });
});

const MPD = (inner) => [
  "<?xml version=\"1.0\"?>",
  "<MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\">",
  "<Period>",
  inner,
  "</Period>",
  "</MPD>"
].join("\n");

test("DASHのRepresentationを抽出しAdaptationSetのmimeTypeを継承する", () => {
  const xml = MPD([
    "<AdaptationSet mimeType=\"video/mp4\">",
    "<Representation id=\"v1\" bandwidth=\"500000\" width=\"640\" height=\"360\"/>",
    "<Representation id=\"v2\" bandwidth=\"1500000\" width=\"1280\" height=\"720\" mimeType=\"video/webm\"></Representation>",
    "</AdaptationSet>",
    "<AdaptationSet mimeType=\"audio/mp4\">",
    "<Representation id=\"a1\" bandwidth=\"128000\"/>",
    "</AdaptationSet>"
  ].join("\n"));
  const r = parseDashRepresentations(xml);
  assert.equal(r.ok, true);
  assert.deepEqual(r.representations, [
    { id: "v1", bandwidth: 500000, width: 640, height: 360, mimeType: "video/mp4" },
    { id: "v2", bandwidth: 1500000, width: 1280, height: 720, mimeType: "video/webm" },
    { id: "a1", bandwidth: 128000, width: null, height: null, mimeType: "audio/mp4" }
  ]);
});

test("ContentProtection があれば encrypted", () => {
  const xml = MPD([
    "<AdaptationSet mimeType=\"video/mp4\">",
    "<ContentProtection schemeIdUri=\"urn:mpeg:dash:mp4protection:2011\"/>",
    "<Representation id=\"v1\" bandwidth=\"500000\"/>",
    "</AdaptationSet>"
  ].join("\n"));
  assert.deepEqual(parseDashRepresentations(xml), { ok: false, reason: "encrypted" });
});

test("MPDでない入力やRepresentationが無い場合は invalid_manifest", () => {
  assert.deepEqual(parseDashRepresentations("<html></html>"), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseDashRepresentations(MPD("")), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseDashRepresentations(undefined), { ok: false, reason: "invalid_manifest" });
});
