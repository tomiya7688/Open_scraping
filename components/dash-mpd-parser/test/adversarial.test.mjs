import assert from "node:assert/strict";
import test from "node:test";

import { parseMpd } from "../dash-mpd-parser.mjs";

// 目的: 文字列でない入力（null・undefined・Buffer・数値・オブジェクト）を例外なく invalid_input とすること
test("文字列でない入力は例外なく invalid_input", () => {
  for (const mpd of [null, undefined, Buffer.from("<MPD/>"), 42, {}]) {
    assert.deepEqual(parseMpd(mpd), { ok: false, reason: "invalid_input" });
  }
});

// 目的: UTF-8 のバイト上限（256KiB）の境界を確かめること。ちょうどは通り（ここでは中身不足で invalid_manifest）、超えると mpd_too_large
test("UTF-8 バイト上限の境界", () => {
  assert.deepEqual(parseMpd("<MPD>" + " ".repeat(262_144 - 5)), { ok: false, reason: "invalid_manifest" });
  assert.deepEqual(parseMpd("<MPD>" + " ".repeat(262_145 - 5)), { ok: false, reason: "mpd_too_large" });
  // 1文字2バイトの文字でも UTF-8 のバイト数で判定すること
  assert.deepEqual(parseMpd("é".repeat(131_073)), { ok: false, reason: "mpd_too_large" });
});

// 目的: MPD ではない入力（空・HTML・閉じていない MPD・コメントに隠れた MPD）を invalid_manifest とすること
test("MPD でない入力は invalid_manifest", () => {
  for (const mpd of ["", "<html></html>", "<MPD", "<!-- <MPD> --> <x/>"]) {
    assert.deepEqual(parseMpd(mpd), { ok: false, reason: "invalid_manifest" }, mpd);
  }
});

// 目的: ContentProtection は大文字小文字を問わず encrypted とし、コメント内の ContentProtection は無視すること
test("ContentProtection の判定は大小文字を問わず、コメント内は無視する", () => {
  assert.deepEqual(parseMpd('<MPD><Period><AdaptationSet><contentprotection schemeIdUri="x"/></AdaptationSet></Period></MPD>'), { ok: false, reason: "encrypted" });
  const commented = '<MPD><Period><AdaptationSet><!-- <ContentProtection/> --><Representation id="1" bandwidth="100"><SegmentBase/></Representation></AdaptationSet></Period></MPD>';
  assert.deepEqual(parseMpd(commented), {
    ok: true,
    value: { representations: [{ id: "1", bandwidth: 100, codecs: null, segment_count: 1 }] },
  });
});

// 目的: SegmentTimeline の r が負・小数・非数の場合は segment_count を null とし、r が空なら 1 区間として数えること
test("S の r の異常値は segment_count を null にする", () => {
  const make = (r) => `<MPD><Period><AdaptationSet><Representation id="1"><SegmentTimeline><S r="${r}" d="1"/></SegmentTimeline></Representation></AdaptationSet></Period></MPD>`;
  for (const r of ["-1", "1.5", "abc"]) {
    assert.equal(parseMpd(make(r)).value.representations[0].segment_count, null, r);
  }
  assert.equal(parseMpd(make("")).value.representations[0].segment_count, 1);
});

// 目的: 2.3万個の S（各 r=9）を含む大きな SegmentTimeline でも例外なく、区間数の合計（23000 × 10）を返すこと
test("大量の S を含む SegmentTimeline を正しく数える", () => {
  const segments = '<S r="9"/>'.repeat(23_000);
  const mpd = `<MPD><Period><AdaptationSet><Representation id="1"><SegmentTimeline>${segments}</SegmentTimeline></Representation></AdaptationSet></Period></MPD>`;
  const result = parseMpd(mpd);
  assert.equal(result.ok, true);
  assert.equal(result.value.representations[0].segment_count, 230_000);
});

// 目的: bandwidth が Infinity（1e400）になる値は null にし、閉じていない Representation は登録されず invalid_manifest になること
test("bandwidth の無限大と閉じていない Representation", () => {
  const mpd = '<MPD><Period><AdaptationSet><Representation id="1" bandwidth="1e400"><SegmentBase/></Representation></AdaptationSet></Period></MPD>';
  assert.equal(parseMpd(mpd).value.representations[0].bandwidth, null);
  assert.deepEqual(parseMpd('<MPD><Representation id="1">'), { ok: false, reason: "invalid_manifest" });
});
