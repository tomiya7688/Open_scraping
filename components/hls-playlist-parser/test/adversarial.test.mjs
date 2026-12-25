import assert from "node:assert/strict";
import test from "node:test";

import { parseHlsPlaylist } from "../hls-playlist-parser.mjs";

// 目的: 文字列以外（null・未定義・数値・Buffer）の入力を INVALID_INPUT として拒否すること
test("文字列以外の入力は INVALID_INPUT になる", () => {
  for (const text of [null, undefined, 123, Buffer.from("#EXTM3U")]) {
    assert.deepEqual(parseHlsPlaylist(text), { ok: false, reason: "INVALID_INPUT" });
  }
});

// 目的: 空文字や空白だけの入力を NOT_HLS として拒否すること
test("空文字や空白だけの入力は NOT_HLS になる", () => {
  assert.deepEqual(parseHlsPlaylist(""), { ok: false, reason: "NOT_HLS" });
  assert.deepEqual(parseHlsPlaylist("   \n  \n"), { ok: false, reason: "NOT_HLS" });
});

// 目的: 20000行ちょうどは受け入れ、20001行は TOO_MANY_LINES で拒否すること（境界値）
test("行数の上限の境界値を正しく判定する", () => {
  const exact = ["#EXTM3U", ...Array(19_999).fill("#EXT-X-VERSION:3")].join("\n");
  assert.equal(parseHlsPlaylist(exact).ok, true);
  const over = ["#EXTM3U", ...Array(20_000).fill("#EXT-X-VERSION:3")].join("\n");
  assert.deepEqual(parseHlsPlaylist(over), { ok: false, reason: "TOO_MANY_LINES" });
});

// 目的: 5万文字の長い CODECS 属性（カンマを含む）を例外なく読み、値を失わないこと
test("長い CODECS 属性を例外なく読み取る", () => {
  const codecs = "a".repeat(50_000) + ",b";
  const text = `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="${codecs}"\nv.m3u8`;
  const r = parseHlsPlaylist(text);
  assert.equal(r.ok, true);
  assert.equal(r.playlist.variants[0].codecs, codecs);
});

// 目的: 「A=」が大量に並ぶ属性行でも例外なく解析が終わること
test("同じ記号が大量に並ぶ属性行でも例外を投げない", () => {
  const text = `#EXTM3U\n#EXT-X-STREAM-INF:${"A=".repeat(50_000)}\nv.m3u8`;
  assert.equal(parseHlsPlaylist(text).ok, true);
});

// 目的: 極端な長さの値（1e400・Infinity・NaN）を有限の数値でないため null にすること
test("極端な数値の属性と EXTINF は null になる", () => {
  const master = parseHlsPlaylist("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1e400\nv.m3u8");
  assert.equal(master.playlist.variants[0].bandwidth, null);
  const media = parseHlsPlaylist("#EXTM3U\n#EXTINF:Infinity,\na.ts\n#EXTINF:NaN,\nb.ts");
  assert.deepEqual(media.playlist.segments.map((s) => s.duration_s), [null, null]);
});

// 目的: METHOD が無い鍵や、SESSION-KEY の SAMPLE-AES を保護ありとして PROTECTED で拒否すること
test("保護された鍵は PROTECTED で拒否される", () => {
  assert.deepEqual(parseHlsPlaylist('#EXTM3U\n#EXT-X-KEY:URI="k"\na.ts'), { ok: false, reason: "PROTECTED" });
  assert.deepEqual(
    parseHlsPlaylist("#EXTM3U\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI=\"k\"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8"),
    { ok: false, reason: "PROTECTED" },
  );
  assert.equal(parseHlsPlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\na.ts').ok, true);
});

// 目的: CRLF・CR・LF が混在し、BOM が付いていても正しく解析できること
test("改行の混在と BOM を正しく扱う", () => {
  const text = "\uFEFF#EXTM3U\r\n#EXTINF:2,\r\na.ts\r#EXTINF:3,\nb.ts\r\n#EXT-X-ENDLIST";
  const r = parseHlsPlaylist(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.playlist.segments, [
    { uri: "a.ts", duration_s: 2 },
    { uri: "b.ts", duration_s: 3 },
  ]);
  assert.equal(r.playlist.endlist, true);
});

// 目的: STREAM-INF の直後に URI が無い場合、その属性を捨てて variants が空になること
test("URI の無い STREAM-INF は variants に含めない", () => {
  const r = parseHlsPlaylist("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\n#EXT-X-ENDLIST");
  assert.deepEqual(r.playlist, { variants: [] });
});
