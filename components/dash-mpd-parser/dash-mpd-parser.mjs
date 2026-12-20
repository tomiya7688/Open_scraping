/*
{
  "責務": "取得済みの DASH MPD（XML 文字列）から Representation の id・bandwidth・codecs・セグメント数を取り出す",
  "処理": "文字列の型と UTF-8 のサイズ上限（256KiB）を確かめる。XML コメントを除いたうえで MPD ルートと ContentProtection を調べる。AdaptationSet と Representation の開始・終了タグを出現順に走査し、属性と、SegmentTemplate・SegmentTimeline・S・SegmentList・SegmentURL・SegmentBase の要素からセグメント数を集める。通信・ファイル読込・書込は行わない",
  "引数": "mpd: DASH MPD の XML 文字列（UTF-8 で 256KiB 以下）",
  "戻り値": "成功 { ok: true, value: { representations: [{ id, bandwidth, codecs, segment_count }] } }。失敗 { ok: false, reason }。数値や文字列が無い項目は null。例外は投げない",
  "補足": [
    "ContentProtection があれば encrypted とし、DRM の回避は行わない",
    "セグメント数は SegmentTimeline（1 + r の合計）と SegmentList（SegmentURL の数）から求める。SegmentTemplate のみ（期間からの算出が必要）や r が負の場合は null",
    "セグメント指定が無い Representation（BaseURL のみ、SegmentBase）は単一ファイルとみなし 1 とする",
    "XML の完全な解析は行わず、正規表現で必要な要素だけを読む。名前空間の接頭辞付き要素は対象外"
  ]
}
*/

// 入力 MPD の上限（UTF-8 のバイト数、256KiB）
const MAX_MPD_BYTES = 256 * 1024;

/*
{
  "責務": "失敗結果を作る",
  "処理": "reason を入れた失敗オブジェクトを返す",
  "引数": "reason: 失敗理由のコード（小文字の英字と下線）",
  "戻り値": "{ ok: false, reason }"
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": "XML のコメントを取り除く",
  "処理": "<!-- から --> までを正規表現で消す。コメント内の要素（ContentProtection など）を判定に使わないためにある",
  "引数": "xml: MPD の XML 文字列",
  "戻り値": "コメントを除いた文字列"
}
*/
function stripComments(xml) {
  return xml.replace(/<!--[\s\S]*?-->/g, "");
}

/*
{
  "責務": "XML 属性（name=\"value\"）の値を 1 つ取り出す",
  "処理": "属性の前に空白があるものだけを対象に、ダブル/シングルの引用符で囲まれた値を返す。無ければ null",
  "引数": "attrs: 要素の属性部分の文字列, name: 属性名",
  "戻り値": "属性値の文字列、または null"
}
*/
function readXmlAttr(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const m = attrs.match(re);
  if (!m) return null;
  return m[1] ?? m[2];
}

/*
{
  "責務": "数値の属性を有限の数に変換する",
  "処理": "null または空白だけの値は null にする。Number で変換し、有限でなければ null にする",
  "引数": "value: 属性値の文字列、または null",
  "戻り値": "有限の数、または null"
}
*/
function toFiniteNumber(value) {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/*
{
  "責務": "セグメント指定の集計用の入れ物を作る",
  "処理": "各種要素の有無と、SegmentTimeline・SegmentList の集計値を初期値で持つ",
  "引数": "なし",
  "戻り値": "{ template, timeline, timelineCount, timelineUnknown, list, urlCount, base } を持つオブジェクト",
  "フィールド": {
    "template": "SegmentTemplate があるか",
    "timeline": "SegmentTimeline（または S）があるか",
    "timelineCount": "S の 1 + r の合計",
    "timelineUnknown": "r が負または整数でない S があるか",
    "list": "SegmentList（または SegmentURL）があるか",
    "urlCount": "SegmentURL の数",
    "base": "SegmentBase があるか"
  }
}
*/
function newSegmentInfo() {
  return {
    template: false,
    timeline: false,
    timelineCount: 0,
    timelineUnknown: false,
    list: false,
    urlCount: 0,
    base: false
  };
}

/*
{
  "責務": "セグメント指定の要素が 1 つでもあるかを判定する",
  "処理": "template・timeline・list・base のいずれかが true なら true",
  "引数": "seg: newSegmentInfo の形のオブジェクト",
  "戻り値": "指定があれば true"
}
*/
function hasSegmentInfo(seg) {
  return seg.template || seg.timeline || seg.list || seg.base;
}

/*
{
  "責務": "集計したセグメント指定からセグメント数を求める",
  "処理": "SegmentTimeline があれば 1 + r の合計（r が負なら null）。SegmentList があれば SegmentURL の数（0 なら null）。SegmentTemplate のみなら期間が必要なので null。どれも無ければ単一ファイルとして 1",
  "引数": "seg: newSegmentInfo の形のオブジェクト",
  "戻り値": "セグメント数の整数、または確定できない場合 null"
}
*/
function countSegments(seg) {
  if (seg.timeline) return seg.timelineUnknown ? null : seg.timelineCount;
  if (seg.list) return seg.urlCount > 0 ? seg.urlCount : null;
  if (seg.template) return null;
  // SegmentBase か BaseURL のみの単一ファイル
  return 1;
}

/*
{
  "責務": "DASH MPD から Representation の情報を取り出す",
  "処理": [
    "文字列でなければ invalid_input、UTF-8 で 256KiB を超えれば mpd_too_large とする",
    "コメントを除き、MPD ルートが無ければ invalid_manifest とする",
    "ContentProtection があれば encrypted とし、解析を打ち切る（DRM は回避しない）",
    "AdaptationSet の codecs と SegmentTemplate 等を保持し、Representation の終了時に自分の指定が無ければ AdaptationSet の指定を使う",
    "Representation が 1 件も無ければ invalid_manifest とする"
  ],
  "引数": "mpd: DASH MPD の XML 文字列",
  "戻り値": "成功 { ok: true, value: { representations } }、失敗 { ok: false, reason }。例外は投げない",
  "副作用": "なし（通信・ファイル読込・書込は行わない）"
}
*/
export function parseMpd(mpd) {
  if (typeof mpd !== "string") return fail("invalid_input");
  if (Buffer.byteLength(mpd, "utf8") > MAX_MPD_BYTES) return fail("mpd_too_large");

  const xml = stripComments(mpd);
  if (!/<MPD[\s>]/.test(xml)) return fail("invalid_manifest");
  // 暗号化・DRM の指定があれば、非DRMの取得対象外として打ち切る
  if (/<ContentProtection[\s/>]/i.test(xml)) return fail("encrypted");

  const representations = [];
  // 現在開いている AdaptationSet（無ければ null）
  let adaptation = null;
  // 現在開いている Representation（無ければ null）
  let current = null;
  const tagRe = /<(\/?)(AdaptationSet|Representation|SegmentTemplate|SegmentTimeline|S|SegmentList|SegmentURL|SegmentBase)\b([^>]*)>/g;

  for (const m of xml.matchAll(tagRe)) {
    const [, closing, name, rawAttrs] = m;
    const selfClosing = rawAttrs.trimEnd().endsWith("/");

    if (name === "AdaptationSet") {
      if (closing) {
        adaptation = null;
      } else if (!selfClosing) {
        adaptation = { codecs: readXmlAttr(rawAttrs, "codecs"), seg: newSegmentInfo() };
      }
      continue;
    }

    if (name === "Representation") {
      if (closing) {
        if (current !== null) {
          // 自分のセグメント指定が無ければ AdaptationSet の指定を使う
          const seg = hasSegmentInfo(current.seg) ? current.seg : current.fallbackSeg;
          representations.push({
            id: current.id,
            bandwidth: current.bandwidth,
            codecs: current.codecs,
            segment_count: countSegments(seg)
          });
          current = null;
        }
        continue;
      }
      const base = {
        id: readXmlAttr(rawAttrs, "id"),
        bandwidth: toFiniteNumber(readXmlAttr(rawAttrs, "bandwidth")),
        codecs: readXmlAttr(rawAttrs, "codecs") ?? adaptation?.codecs ?? null
      };
      if (selfClosing) {
        // 子要素が無いので AdaptationSet の指定だけで数える
        const seg = adaptation?.seg ?? newSegmentInfo();
        representations.push({ ...base, segment_count: countSegments(seg) });
      } else {
        current = { ...base, seg: newSegmentInfo(), fallbackSeg: adaptation?.seg ?? newSegmentInfo() };
      }
      continue;
    }

    // ここから下はセグメント指定の要素。閉じタグは集計に使わない
    if (closing) continue;
    // 開いている Representation があればその指定へ、無ければ AdaptationSet の指定へ集計する
    const target = current !== null ? current.seg : adaptation?.seg;
    if (!target) continue;
    switch (name) {
      case "SegmentTemplate":
        target.template = true;
        break;
      case "SegmentTimeline":
        target.timeline = true;
        break;
      case "S": {
        // S は SegmentTimeline の中の 1 区間。r は同じ区間の繰り返し回数
        target.timeline = true;
        const repeat = readXmlAttr(rawAttrs, "r");
        const count = repeat === null || repeat.trim() === "" ? 0 : Number(repeat);
        if (!Number.isInteger(count) || count < 0) target.timelineUnknown = true;
        else target.timelineCount += 1 + count;
        break;
      }
      case "SegmentList":
        target.list = true;
        break;
      case "SegmentURL":
        target.list = true;
        target.urlCount += 1;
        break;
      case "SegmentBase":
        target.base = true;
        break;
      default:
        break;
    }
  }

  if (representations.length === 0) return fail("invalid_manifest");
  return { ok: true, value: { representations } };
}
