import assert from "node:assert/strict";
import test from "node:test";

import { parseHlsPlaylist } from "../hls-playlist-parser.mjs";

test("マスタープレイリストから variants を読む", () => {
  const text = [
    "#EXTM3U",
    "#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=640x360,CODECS=\"avc1.4d401e,mp4a.40.2\"",
    "low/index.m3u8",
    "#EXT-X-STREAM-INF:BANDWIDTH=2560000",
    "high/index.m3u8",
    ""
  ].join("\n");
  assert.deepEqual(parseHlsPlaylist(text), {
    ok: true,
    playlist: {
      variants: [
        { uri: "low/index.m3u8", bandwidth: 1280000, resolution: "640x360", codecs: "avc1.4d401e,mp4a.40.2" },
        { uri: "high/index.m3u8", bandwidth: 2560000, resolution: null, codecs: null }
      ]
    }
  });
});

test("メディアプレイリストから segments と target_duration と endlist を読む", () => {
  const text = [
    "#EXTM3U",
    "#EXT-X-TARGETDURATION:10",
    "#EXTINF:9.5,first",
    "seg/0.ts",
    "#EXTINF:8,",
    "https://cdn.example.com/seg/1.ts",
    "#EXT-X-ENDLIST",
    ""
  ].join("\n");
  assert.deepEqual(parseHlsPlaylist(text), {
    ok: true,
    playlist: {
      segments: [
        { uri: "seg/0.ts", duration_s: 9.5 },
        { uri: "https://cdn.example.com/seg/1.ts", duration_s: 8 }
      ],
      target_duration: 10,
      endlist: true
    }
  });
});

test("EXT-X-ENDLIST が無ければ endlist は false になる", () => {
  const result = parseHlsPlaylist("#EXTM3U\n#EXTINF:4.0,\na.ts\n");
  assert.equal(result.ok, true);
  assert.equal(result.playlist.endlist, false);
  assert.equal(result.playlist.target_duration, null);
});

test("CRLF と CR も行区切りとして扱う", () => {
  const expected = { ok: true, playlist: { segments: [{ uri: "a.ts", duration_s: 2 }], target_duration: 3, endlist: true } };
  assert.deepEqual(parseHlsPlaylist("#EXTM3U\r\n#EXT-X-TARGETDURATION:3\r\n#EXTINF:2,\r\na.ts\r\n#EXT-X-ENDLIST\r\n"), expected);
  assert.deepEqual(parseHlsPlaylist("#EXTM3U\r#EXT-X-TARGETDURATION:3\r#EXTINF:2,\ra.ts\r#EXT-X-ENDLIST\r"), expected);
});

test("先頭に BOM があっても #EXTM3U として読む", () => {
  assert.equal(parseHlsPlaylist("\uFEFF#EXTM3U\n#EXTINF:1,\na.ts\n").ok, true);
});

test("先頭が #EXTM3U でなければ NOT_HLS になる", () => {
  assert.deepEqual(parseHlsPlaylist("#EXTINF:1,\na.ts\n"), { ok: false, reason: "NOT_HLS" });
  assert.deepEqual(parseHlsPlaylist(""), { ok: false, reason: "NOT_HLS" });
  assert.deepEqual(parseHlsPlaylist("\n#EXTM3U\n"), { ok: false, reason: "NOT_HLS" });
});

test("文字列以外の入力は INVALID_INPUT になる", () => {
  assert.deepEqual(parseHlsPlaylist(undefined), { ok: false, reason: "INVALID_INPUT" });
  assert.deepEqual(parseHlsPlaylist(42), { ok: false, reason: "INVALID_INPUT" });
  assert.deepEqual(parseHlsPlaylist(null), { ok: false, reason: "INVALID_INPUT" });
});

test("EXT-X-KEY の METHOD が NONE 以外なら PROTECTED になる", () => {
  const aes = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"https://k.example.com/key\"\n#EXTINF:1,\na.ts\n";
  const sample = "#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://x\",KEYFORMAT=\"com.apple.streamingkeydelivery\"\n#EXTINF:1,\na.ts\n";
  assert.deepEqual(parseHlsPlaylist(aes), { ok: false, reason: "PROTECTED" });
  assert.deepEqual(parseHlsPlaylist(sample), { ok: false, reason: "PROTECTED" });
});

test("マスタープレイリストの EXT-X-KEY でも PROTECTED になる", () => {
  const text = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n";
  assert.deepEqual(parseHlsPlaylist(text), { ok: false, reason: "PROTECTED" });
});

test("EXT-X-SESSION-KEY の保護も PROTECTED になる", () => {
  const text = "#EXTM3U\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI=\"k\"\n#EXTINF:1,\na.ts\n";
  assert.deepEqual(parseHlsPlaylist(text), { ok: false, reason: "PROTECTED" });
});

test("METHOD が NONE の EXT-X-KEY は保護とみなさない", () => {
  const result = parseHlsPlaylist("#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:1,\na.ts\n");
  assert.equal(result.ok, true);
  assert.deepEqual(result.playlist.segments, [{ uri: "a.ts", duration_s: 1 }]);
});

test("METHOD が無い EXT-X-KEY は安全側に倒して PROTECTED になる", () => {
  assert.deepEqual(parseHlsPlaylist("#EXTM3U\n#EXT-X-KEY:URI=\"k\"\n#EXTINF:1,\na.ts\n"), {
    ok: false,
    reason: "PROTECTED"
  });
});

test("行数の上限 20000 行までは受け付け、超えると TOO_MANY_LINES になる", () => {
  const lines = (count) => ["#EXTM3U", ...Array(count - 1).fill("# comment")].join("\n");
  assert.equal(parseHlsPlaylist(lines(20000)).ok, true);
  assert.deepEqual(parseHlsPlaylist(lines(20001)), { ok: false, reason: "TOO_MANY_LINES" });
});

test("URI は相対パスのまま返し、解決しない", () => {
  const result = parseHlsPlaylist("#EXTM3U\n#EXTINF:1,\n../media/a.ts\n");
  assert.equal(result.playlist.segments[0].uri, "../media/a.ts");
});

test("EXTINF の後に URI が無ければセグメントを作らない", () => {
  const result = parseHlsPlaylist("#EXTM3U\n#EXTINF:1,\n#EXTINF:2,\na.ts\n");
  assert.deepEqual(result.playlist.segments, [{ uri: "a.ts", duration_s: 2 }]);
});
