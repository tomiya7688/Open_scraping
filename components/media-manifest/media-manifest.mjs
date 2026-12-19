/*
{
  "責務": "取得済みのHLS（M3U8）およびDASH（MPD）のテキストを解析し、非DRMの取得対象かを判定する",
  "処理": "通信やファイル読込は行わず、与えられた文字列のみを解析する。暗号化・DRMを示す指定が見つかった場合は解析を打ち切り encrypted を返す。DRMの回避は行わない",
  "引数": "text または xmlText: 取得済みのマニフェスト文字列",
  "戻り値": "成功時 {ok:true, ...}。失敗時 {ok:false, reason: 'encrypted' | 'invalid_manifest'}。例外は投げない"
}
*/

/*
{
  "責務": "HLSの属性リスト（KEY=VALUE,...）を連想配列に変換する",
  "処理": "引用符で囲まれた値の中のカンマを区切りとみなさないように正規表現で走査する。値の引用符は外す",
  "引数": "raw: 属性リスト文字列（例: BANDWIDTH=1280000,RESOLUTION=\"1280x720\"）",
  "戻り値": "{ 属性名: 値の文字列 } のオブジェクト"
}
*/
function parseAttributes(raw) {
  const attrs = {};
  // 属性名=値（値は引用符付きか、次のカンマまで）
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  for (const m of raw.matchAll(re)) {
    attrs[m[1]] = m[2].startsWith('"') ? m[2].slice(1, -1) : m[2];
  }
  return attrs;
}

/*
{
  "責務": "HLSのテキストを マスタープレイリスト または メディアプレイリスト として解析する",
  "処理": "先頭行が #EXTM3U であることを確認する。#EXT-X-KEY / #EXT-X-SESSION-KEY の METHOD が NONE 以外なら encrypted とする。#EXT-X-STREAM-INF があればマスタープレイリストとして variant を集める。#EXTINF があればメディアプレイリストとして segment と合計秒を集める。どちらでもなければ invalid_manifest とする",
  "引数": "text: HLSのM3U8文字列",
  "戻り値": "マスター: {ok:true, type:'master', variants:[{bandwidth, resolution, uri}]}。メディア: {ok:true, type:'media', segments:[{duration, uri}], total_duration}。失敗: {ok:false, reason}"
}
*/
export function parseHls(text) {
  const invalid = { ok: false, reason: "invalid_manifest" };
  if (typeof text !== "string") return invalid;
  // 先頭のBOMを除き、空行を捨てる
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines[0] !== "#EXTM3U") return invalid;

  // 暗号化の指定があれば、非DRMの取得対象外として打ち切る
  for (const line of lines) {
    if (line.startsWith("#EXT-X-KEY:") || line.startsWith("#EXT-X-SESSION-KEY:")) {
      const attrs = parseAttributes(line.slice(line.indexOf(":") + 1));
      if (attrs.METHOD === undefined) return invalid;
      if (attrs.METHOD !== "NONE") return { ok: false, reason: "encrypted" };
    }
  }

  const isMaster = lines.some((line) => line.startsWith("#EXT-X-STREAM-INF"));
  const isMedia = lines.some((line) => line.startsWith("#EXTINF:"));
  if (isMaster === isMedia) return invalid; // 両方・どちらも無い場合は不正

  if (isMaster) {
    const variants = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].startsWith("#EXT-X-STREAM-INF:")) continue;
      const attrs = parseAttributes(lines[i].slice(lines[i].indexOf(":") + 1));
      // STREAM-INF の直後の非コメント行がそのvariantのURI
      const uri = lines[i + 1];
      if (uri === undefined || uri.startsWith("#")) return invalid;
      const bandwidth = attrs.BANDWIDTH === undefined ? null : Number(attrs.BANDWIDTH);
      variants.push({
        bandwidth: Number.isFinite(bandwidth) ? bandwidth : null,
        resolution: attrs.RESOLUTION ?? null,
        uri
      });
      i += 1;
    }
    if (variants.length === 0) return invalid;
    return { ok: true, type: "master", variants };
  }

  // メディアプレイリスト: #EXTINF の直後のURIをsegmentとして集める
  const segments = [];
  let pendingDuration = null;
  let total = 0;
  for (const line of lines) {
    if (line.startsWith("#EXTINF:")) {
      const duration = Number.parseFloat(line.slice("#EXTINF:".length));
      if (!Number.isFinite(duration) || duration < 0) return invalid;
      pendingDuration = duration;
    } else if (line.startsWith("#")) {
      continue;
    } else {
      // #EXTINF の無いURIは不正
      if (pendingDuration === null) return invalid;
      segments.push({ duration: pendingDuration, uri: line });
      total += pendingDuration;
      pendingDuration = null;
    }
  }
  if (pendingDuration !== null || segments.length === 0) return invalid;
  return { ok: true, type: "media", segments, total_duration: total };
}

/*
{
  "責務": "XML属性（name=\"value\"）の値を1つ取り出す",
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
  "責務": "DASH MPDのRepresentationを簡易に抽出する",
  "処理": "MPDルートの存在を確認する。ContentProtection要素があれば encrypted とする。AdaptationSetの mimeType を保持し、Representation に mimeType が無い場合の既定値とする。正規表現で各Representationの id, bandwidth, width, height, mimeType を取り出す。XMLの完全な解析は行わない",
  "引数": "xmlText: DASH MPDのXML文字列",
  "戻り値": "成功: {ok:true, representations:[{id, bandwidth, width, height, mimeType}]}。失敗: {ok:false, reason}。数値が無い項目は null"
}
*/
export function parseDashRepresentations(xmlText) {
  const invalid = { ok: false, reason: "invalid_manifest" };
  if (typeof xmlText !== "string" || !/<MPD[\s>]/.test(xmlText)) return invalid;
  if (/<ContentProtection[\s/>]/i.test(xmlText)) return { ok: false, reason: "encrypted" };

  const representations = [];
  let adaptationMime = null;
  // AdaptationSet と Representation の開始・終了タグを出現順に走査する
  const tagRe = /<(\/?)(AdaptationSet|Representation)\b([^>]*)>/g;
  for (const m of xmlText.matchAll(tagRe)) {
    const [, closing, name, rawAttrs] = m;
    const selfClosing = rawAttrs.trimEnd().endsWith("/");
    if (name === "AdaptationSet") {
      if (closing) {
        adaptationMime = null;
      } else if (!selfClosing) {
        adaptationMime = readXmlAttr(rawAttrs, "mimeType") ?? readXmlAttr(rawAttrs, "contentType");
      }
      continue;
    }
    if (closing) continue;
    const toNumber = (value) => {
      if (value === null) return null;
      const n = Number(value);
      return Number.isFinite(n) ? n : null;
    };
    representations.push({
      id: readXmlAttr(rawAttrs, "id"),
      bandwidth: toNumber(readXmlAttr(rawAttrs, "bandwidth")),
      width: toNumber(readXmlAttr(rawAttrs, "width")),
      height: toNumber(readXmlAttr(rawAttrs, "height")),
      mimeType: readXmlAttr(rawAttrs, "mimeType") ?? adaptationMime
    });
  }
  if (representations.length === 0) return invalid;
  return { ok: true, representations };
}
