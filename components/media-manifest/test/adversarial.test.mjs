import assert from "node:assert/strict";
import test from "node:test";

import { parseHls, parseDashRepresentations } from "../media-manifest.mjs";

// 目的: 文字列でない入力（null・undefined・Buffer・数値）は両パーサーとも例外なく ok:false を返すこと
test("文字列でない入力は両方とも ok:false を返す", () => {
  for (const input of [null, undefined, 42, Buffer.from("#EXTM3U")]) {
    assert.equal(parseHls(input).ok, false, String(input));
    assert.equal(parseDashRepresentations(input).ok, false, String(input));
  }
});

// 目的: 10万セグメントのメディアプレイリストを解析でき、件数と合計時間が一致すること
test("10万セグメントのメディアプレイリストを解析できる", () => {
  const lines = ["#EXTM3U", "#EXTINF:1.0,", "seg.ts"];
  const body = Array.from({ length: 100_000 }, (_, i) => `#EXTINF:1.0,\nseg${i}.ts`).join("\n");
  const result = parseHls(lines.join("\n") + "\n" + body);
  assert.equal(result.ok, true);
  assert.equal(result.segments.length, 100_001);
  assert.equal(result.total_duration, 100_001);
});

// 目的: #EXTINF の長さが NaN・Infinity・負数・非数字の時は invalid_manifest になること
test("#EXTINF の不正な長さは invalid_manifest になる", () => {
  for (const d of ["NaN", "Infinity", "-1", "abc", "1e400"]) {
    const result = parseHls(`#EXTM3U\n#EXTINF:${d},\nseg.ts`);
    assert.equal(result.ok, false, d);
    assert.equal(result.reason, "invalid_manifest", d);
  }
});

// 目的: 末尾に URI の無いマスターや、URI が # で始まるバリアントは invalid_manifest になること
test("マスタープレイリストの URI 欠落は invalid_manifest になる", () => {
  const missing = parseHls("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100");
  assert.equal(missing.ok, false);
  const commented = parseHls("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\n#EXT-X-MEDIA:x\n");
  assert.equal(commented.ok, false);
});

// 目的: 10万文字の BANDWIDTH や不正な値は bandwidth を null にし、例外にならないこと
test("BANDWIDTH の巨大値や不正値は null として扱われる", () => {
  const huge = "9".repeat(100_000);
  const result = parseHls(`#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=${huge}\nv.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH="abc"\nw.m3u8`);
  assert.equal(result.ok, true);
  assert.deepEqual(result.variants.map((v) => v.bandwidth), [null, null]);
});

// 目的: 100,000 個の Representation を持つ MPD を解析でき、数値の不正値は null になること
test("大量の Representation と不正な数値を扱える", () => {
  const reps = Array.from({ length: 100_000 }, (_, i) => `<Representation id="r${i}" bandwidth="x" width="NaN"/>`).join("");
  const result = parseDashRepresentations(`<MPD><Period><AdaptationSet mimeType="video/mp4">${reps}</AdaptationSet></Period></MPD>`);
  assert.equal(result.ok, true);
  assert.equal(result.representations.length, 100_000);
  assert.equal(result.representations[0].bandwidth, null);
  assert.equal(result.representations[0].width, null);
  assert.equal(result.representations[0].mimeType, "video/mp4");
});

// 目的: ContentProtection を含む MPD は encrypted になり、MPD 以外の XML は invalid_manifest になること
test("DASH の暗号化と非 MPD の扱いを正しく判定する", () => {
  assert.equal(parseDashRepresentations("<MPD><ContentProtection/></MPD>").reason, "encrypted");
  assert.equal(parseDashRepresentations("<Foo><Representation id='a'/></Foo>").reason, "invalid_manifest");
});
