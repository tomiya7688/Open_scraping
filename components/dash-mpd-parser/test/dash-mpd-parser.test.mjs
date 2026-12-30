import assert from "node:assert/strict";
import test from "node:test";

import { parseMpd } from "../dash-mpd-parser.mjs";

/*
{
  "責務": { "wrapMpd": "Period と AdaptationSet で Representation の内容を包み、MPD の文字列にする" },
  "処理": [ "MPD・Period・AdaptationSet の開始タグで包む", "与えられた本文をそのまま入れる" ],
  "引数": { "body": "AdaptationSet の中に入れる XML 文字列", "attrs": "AdaptationSet の属性部分（省略可）" },
  "戻り値": { "result": "MPD の XML 文字列" }
}
*/
function wrapMpd(body, attrs = 'mimeType="video/mp4"') {
  return `<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period><AdaptationSet ${attrs}>${body}</AdaptationSet></Period></MPD>`;
}

test("Representation の id・bandwidth・codecs を取り出す", () => {
  const mpd = wrapMpd(
    '<Representation id="v1" bandwidth="1000000" codecs="avc1.42c01e"><BaseURL>v1.mp4</BaseURL></Representation>' +
      '<Representation id="v2" bandwidth="2500000" codecs="avc1.640028"><BaseURL>v2.mp4</BaseURL></Representation>'
  );
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.representations, [
    { id: "v1", bandwidth: 1000000, codecs: "avc1.42c01e", segment_count: 1 },
    { id: "v2", bandwidth: 2500000, codecs: "avc1.640028", segment_count: 1 }
  ]);
});

test("codecs は Representation に無ければ AdaptationSet の値を使う", () => {
  const mpd = wrapMpd(
    '<Representation id="a1" bandwidth="128000"><BaseURL>a.m4a</BaseURL></Representation>',
    'mimeType="audio/mp4" codecs="mp4a.40.2"'
  );
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.equal(result.value.representations[0].codecs, "mp4a.40.2");
});

test("SegmentTimeline は 1 + r の合計をセグメント数にする", () => {
  const mpd = wrapMpd(
    '<Representation id="v1" bandwidth="1000000" codecs="avc1.42c01e">' +
      '<SegmentTemplate media="s-$Number$.m4s" initialization="init.mp4" timescale="1000">' +
      '<SegmentTimeline><S t="0" d="2000" r="2"/><S d="1000"/></SegmentTimeline>' +
      "</SegmentTemplate></Representation>"
  );
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  // r="2" は 3 区間、続く S は 1 区間
  assert.equal(result.value.representations[0].segment_count, 4);
});

test("SegmentList は SegmentURL の数をセグメント数にする", () => {
  const mpd = wrapMpd(
    '<Representation id="v1" bandwidth="500000" codecs="avc1.4d401f"><SegmentList>' +
      '<SegmentURL media="a1.m4s"/><SegmentURL media="a2.m4s"/><SegmentURL media="a3.m4s"/>' +
      "</SegmentList></Representation>"
  );
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.equal(result.value.representations[0].segment_count, 3);
});

test("SegmentTemplate のみ（期間からの算出が必要）と負の r は segment_count が null", () => {
  const template = wrapMpd(
    '<Representation id="t1" bandwidth="1" codecs="avc1"><SegmentTemplate media="s-$Number$.m4s" duration="2" timescale="1"/></Representation>'
  );
  const negative = wrapMpd(
    '<Representation id="t2" bandwidth="1" codecs="avc1"><SegmentTemplate media="s.m4s"><SegmentTimeline><S d="2" r="-1"/></SegmentTimeline></SegmentTemplate></Representation>'
  );
  assert.equal(parseMpd(template).value.representations[0].segment_count, null);
  assert.equal(parseMpd(negative).value.representations[0].segment_count, null);
});

test("AdaptationSet 側の SegmentTemplate は Representation に指定が無い時に使う", () => {
  const mpd = wrapMpd(
    '<SegmentTemplate media="s-$Number$.m4s"><SegmentTimeline><S d="1000" r="4"/></SegmentTimeline></SegmentTemplate>' +
      '<Representation id="v1" bandwidth="1" codecs="avc1"></Representation>' +
      '<Representation id="v2" bandwidth="2" codecs="avc1"></Representation>'
  );
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.value.representations.map((r) => r.segment_count),
    [5, 5]
  );
});

test("bandwidth が無い・数でない時は null", () => {
  const mpd = wrapMpd('<Representation id="v1" codecs="avc1"><BaseURL>v.mp4</BaseURL></Representation>');
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.equal(result.value.representations[0].bandwidth, null);
});

test("ContentProtection があれば encrypted で失敗する（DRM は回避しない）", () => {
  const mpd = wrapMpd(
    '<ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"/>' +
      '<Representation id="v1" bandwidth="1" codecs="avc1"><BaseURL>v.mp4</BaseURL></Representation>'
  );
  assert.deepEqual(parseMpd(mpd), { ok: false, reason: "encrypted" });
});

test("コメント内の ContentProtection は DRM とみなさない", () => {
  const mpd = wrapMpd(
    '<!-- <ContentProtection schemeIdUri="x"/> --><Representation id="v1" bandwidth="1" codecs="avc1"><BaseURL>v.mp4</BaseURL></Representation>'
  );
  assert.equal(parseMpd(mpd).ok, true);
});

test("MPD ルートが無い・Representation が無いと invalid_manifest", () => {
  assert.deepEqual(parseMpd("<html></html>"), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseMpd(wrapMpd("<BaseURL>x</BaseURL>")), { ok: false, reason: "invalid_manifest" });
});

test("文字列でない入力は invalid_input で失敗する", () => {
  assert.deepEqual(parseMpd(undefined), { ok: false, reason: "invalid_input" });
  assert.deepEqual(parseMpd(42), { ok: false, reason: "invalid_input" });
});

test("UTF-8 で 256KiB ちょうどは通し、1 バイト超過は mpd_too_large で失敗する", () => {
  const limit = 256 * 1024;
  const head = wrapMpd('<Representation id="v1" bandwidth="1" codecs="avc1"><BaseURL>v.mp4</BaseURL></Representation>', "");
  // 余りを埋めるための XML コメント（ASCII 1 バイトずつ）
  const pad = (n) => "<!--" + "a".repeat(n - 7) + "-->";
  const exact = head + pad(limit - Buffer.byteLength(head, "utf8"));
  assert.equal(Buffer.byteLength(exact, "utf8"), limit);
  assert.equal(parseMpd(exact).ok, true);
  const over = exact + "a";
  assert.deepEqual(parseMpd(over), { ok: false, reason: "mpd_too_large" });
});

test("日本語の属性値も UTF-8 のバイト数で上限を判定する", () => {
  // 「あ」は 3 バイト。上限を超える文字数にして mpd_too_large になることを確かめる
  const big = "あ".repeat(Math.ceil((256 * 1024) / 3) + 1);
  assert.deepEqual(parseMpd(wrapMpd(`<!--${big}-->`)), { ok: false, reason: "mpd_too_large" });
});
