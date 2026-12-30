// 1 入力あたりの行数の上限。これを超える入力は解析せず拒否する
const MAX_LINES = 20000;

/*
{
  "責務": { "parseAttributeList": "EXT-X-* タグの属性リスト（KEY=VALUE の並び）を連想配列にする" },
  "処理": [
    "KEY=\"引用符付きの値\" と KEY=値 を順に取り出す",
    "引用符付きの値は両端の引用符を外し、値の中のカンマはそのまま残す",
    "同じキーが複数あれば後の値で上書きする"
  ],
  "引数": { "text": "タグ名の後ろの属性リスト（例: BANDWIDTH=1000,CODECS=\"a,b\"）" },
  "戻り値": { "attributes": "属性名をキー、文字列値を値とするオブジェクト" },
  "副作用": "なし",
  "補足": "数値の変換は呼び出し側で行う"
}
*/
function parseAttributeList(text) {
  const attributes = {};
  // 引用符付きの値を先に試し、カンマを含む CODECS などを分割しないようにする
  const pattern = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[2];
    const quoted = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"');
    attributes[match[1]] = quoted ? raw.slice(1, -1) : raw;
  }
  return attributes;
}

/*
{
  "責務": { "tagValue": "トリム済みの 1 行が指定タグか判定し、タグの値部分を返す" },
  "処理": [
    "行が \"#<name>:\" で始まれば、その後ろの部分を返す",
    "一致しなければ null を返す"
  ],
  "引数": {
    "line": "前後の空白を除いた 1 行",
    "name": "タグ名（例: EXT-X-STREAM-INF）"
  },
  "戻り値": { "value": "タグの値の文字列、または一致しない時は null" },
  "副作用": "なし",
  "補足": "タグ名の大文字小文字は区別する（HLS の仕様どおり）"
}
*/
function tagValue(line, name) {
  const prefix = "#" + name + ":";
  return line.startsWith(prefix) ? line.slice(prefix.length) : null;
}

/*
{
  "責務": { "toNumberOrNull": "数値として読める文字列を有限の数値にし、読めなければ null を返す" },
  "処理": [
    "文字列の前後の空白を除いて Number に変換する",
    "空文字・NaN・無限大は null にする"
  ],
  "引数": { "text": "数値として読みたい文字列、または undefined" },
  "戻り値": { "number": "有限の数値、または null" },
  "副作用": "なし",
  "補足": "属性が無い時（undefined）も null になる"
}
*/
function toNumberOrNull(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const number = Number(text.trim());
  return Number.isFinite(number) ? number : null;
}

/*
{
  "責務": { "findProtectedKey": "EXT-X-KEY 系のタグのうち、暗号化や DRM を示すものがあるか判定する" },
  "処理": [
    "EXT-X-KEY と EXT-X-SESSION-KEY の行を対象にする",
    "METHOD が NONE 以外（AES-128・SAMPLE-AES など）、または METHOD が無い時は保護ありとする"
  ],
  "引数": { "lines": "前後の空白を除いた全行の配列" },
  "戻り値": { "protected": "保護されたキーがあれば true、無ければ false" },
  "副作用": "なし",
  "補足": "METHOD が無い鍵は仕様上不正だが、安全側に倒して拒否する"
}
*/
function findProtectedKey(lines) {
  for (const line of lines) {
    // 鍵の属性は KEY または SESSION-KEY タグに含まれる
    const keyAttributes = tagValue(line, "EXT-X-KEY") ?? tagValue(line, "EXT-X-SESSION-KEY");
    if (keyAttributes === null) continue;
    const attributes = parseAttributeList(keyAttributes);
    if (attributes.METHOD !== "NONE") return { protected: true };
  }
  return { protected: false };
}

/*
{
  "責務": { "parseMasterPlaylist": "マスタープレイリストの EXT-X-STREAM-INF から variants を作る" },
  "処理": [
    "EXT-X-STREAM-INF の属性を保持し、次の URI 行と組み合わせる",
    "BANDWIDTH は数値、RESOLUTION と CODECS は文字列にし、無ければ null とする",
    "URI は相対パスのまま返す"
  ],
  "引数": { "lines": "前後の空白を除いた全行の配列" },
  "戻り値": { "variants": "[{ uri, bandwidth, resolution, codecs }] の配列" },
  "副作用": "なし",
  "補足": "STREAM-INF の直後に URI が無い場合は、その属性を捨てる"
}
*/
function parseMasterPlaylist(lines) {
  const variants = [];
  // 直前の EXT-X-STREAM-INF の属性（URI 行を待っている間だけ保持する）
  let pendingAttributes = null;
  for (const line of lines) {
    const streamInf = tagValue(line, "EXT-X-STREAM-INF");
    if (streamInf !== null) {
      pendingAttributes = parseAttributeList(streamInf);
      continue;
    }
    // コメントタグ・空行は URI ではないので読み飛ばす
    if (pendingAttributes === null || line === "" || line.startsWith("#")) continue;
    variants.push({
      uri: line,
      bandwidth: toNumberOrNull(pendingAttributes.BANDWIDTH),
      resolution: pendingAttributes.RESOLUTION ?? null,
      codecs: pendingAttributes.CODECS ?? null
    });
    pendingAttributes = null;
  }
  return { variants };
}

/*
{
  "責務": { "parseMediaPlaylist": "メディアプレイリストから segments・target_duration・endlist を作る" },
  "処理": [
    "EXT-X-INF の直後の URI 行を 1 セグメントとして duration_s と組み合わせる",
    "EXT-X-TARGETDURATION を数値にする。無ければ null とする",
    "EXT-X-ENDLIST があれば endlist を true にする",
    "URI は相対パスのまま返す"
  ],
  "引数": { "lines": "前後の空白を除いた全行の配列" },
  "戻り値": { "segments": "[{ uri, duration_s }] の配列", "target_duration": "数値または null", "endlist": "boolean" },
  "副作用": "なし",
  "補足": "EXTINF の後に URI が無い場合は、そのセグメントを作らない"
}
*/
function parseMediaPlaylist(lines) {
  const segments = [];
  let targetDuration = null;
  let endlist = false;
  // 直前の EXTINF の長さ（URI 行を待っている間だけ保持する）
  let pendingSegment = null;
  for (const line of lines) {
    const extinf = tagValue(line, "EXTINF");
    if (extinf !== null) {
      // 形式は「長さ,タイトル」。タイトルは使わない
      const comma = extinf.indexOf(",");
      const durationText = comma === -1 ? extinf : extinf.slice(0, comma);
      pendingSegment = { duration_s: toNumberOrNull(durationText) };
      continue;
    }
    const targetDurationTag = tagValue(line, "EXT-X-TARGETDURATION");
    if (targetDurationTag !== null) {
      targetDuration = toNumberOrNull(targetDurationTag);
      continue;
    }
    if (line === "#EXT-X-ENDLIST") {
      endlist = true;
      continue;
    }
    // EXTINF の後の URI 行だけをセグメントにする
    if (pendingSegment === null || line === "" || line.startsWith("#")) continue;
    segments.push({ uri: line, duration_s: pendingSegment.duration_s });
    pendingSegment = null;
  }
  return { segments, target_duration: targetDuration, endlist };
}

/*
{
  "責務": { "parseHlsPlaylist": "m3u8 の文字列を解析し、マスター・メディアのどちらかの情報を返す" },
  "処理": [
    "入力が文字列でなければ INVALID_INPUT を返す",
    "改行（CRLF・LF・CR）で分割し、行数が上限を超えれば TOO_MANY_LINES を返す",
    "BOM を除いた先頭行が #EXTM3U でなければ NOT_HLS を返す",
    "EXT-X-KEY の METHOD が NONE 以外なら PROTECTED を返す",
    "EXT-X-STREAM-INF があればマスタープレイリストとして variants を返す",
    "無ければメディアプレイリストとして segments・target_duration・endlist を返す"
  ],
  "引数": { "text": "m3u8 の全文（文字列）" },
  "戻り値": {
    "ok": "成功なら true、失敗なら false",
    "reason": "失敗時のみ。INVALID_INPUT・TOO_MANY_LINES・NOT_HLS・PROTECTED のいずれか",
    "playlist": "成功時のみ。{ variants } または { segments, target_duration, endlist }"
  },
  "副作用": "なし（外部への I/O を行わない）",
  "補足": [
    "URI の相対パスは解決せず、書かれたままの値を返す",
    "行数の判定は先頭行の判定より先に行う（大きな入力を早く拒否するため）"
  ]
}
*/
export function parseHlsPlaylist(text) {
  if (typeof text !== "string") return { ok: false, reason: "INVALID_INPUT" };

  // 改行の種類を問わず行に分ける
  const rawLines = text.split(/\r\n|\r|\n/);
  if (rawLines.length > MAX_LINES) return { ok: false, reason: "TOO_MANY_LINES" };

  // 先頭の BOM を外し、各行の前後の空白を除く
  const lines = rawLines.map((line, index) => (index === 0 ? line.replace(/^\uFEFF/, "") : line).trim());
  if (lines[0] !== "#EXTM3U") return { ok: false, reason: "NOT_HLS" };

  if (findProtectedKey(lines).protected) return { ok: false, reason: "PROTECTED" };

  // マスタープレイリストは EXT-X-STREAM-INF を持つ
  const isMaster = lines.some((line) => tagValue(line, "EXT-X-STREAM-INF") !== null);
  const playlist = isMaster ? parseMasterPlaylist(lines) : parseMediaPlaylist(lines);
  return { ok: true, playlist };
}
