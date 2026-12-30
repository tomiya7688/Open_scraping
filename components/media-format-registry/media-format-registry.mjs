/*
{
  "責務": "動画の対応形式（MP4/WebM/MOV/MKV と HLS・DASH の manifest）の定数表を持ち、候補の URL 拡張子・extension・mime から形式・対応可否・データ種別を判定する。DRM 指定は対象外とする",
  "処理": "候補の URL 拡張子・extension・mime を形式に対応づけ、食い違いを検出する。DRM 指定、形式の不明、codecs の不一致の順に理由を決める。ネットワークとファイルには触れない",
  "引数": "candidate: { url, mime, extension, codecs? } の形のオブジェクト（classifyMedia の引数）",
  "戻り値": "{ format, supported, data_kind, reason, mismatch } の判定結果（classifyMedia の戻り値）",
  "補足": [ "対応形式の表は MEDIA_FORMATS に定数として置く", "判定は純粋関数で、画像・動画データの取得やデコードは行わない" ]
}
*/

// 対応する動画形式の表。キーは形式名、値はファイル種別・拡張子・MIME・対応コーデックを持つ。
export const MEDIA_FORMATS = Object.freeze({
  mp4: Object.freeze({
    data_kind: "video-file",
    extensions: Object.freeze(["mp4", "m4v"]),
    mimes: Object.freeze(["video/mp4"]),
    codecs: Object.freeze(["h264", "aac"])
  }),
  webm: Object.freeze({
    data_kind: "video-file",
    extensions: Object.freeze(["webm"]),
    mimes: Object.freeze(["video/webm"]),
    codecs: Object.freeze(["vp9", "opus"])
  }),
  mov: Object.freeze({
    data_kind: "video-file",
    extensions: Object.freeze(["mov"]),
    mimes: Object.freeze(["video/quicktime"]),
    codecs: Object.freeze(["h264", "aac"])
  }),
  mkv: Object.freeze({
    data_kind: "video-file",
    extensions: Object.freeze(["mkv"]),
    mimes: Object.freeze(["video/x-matroska"]),
    codecs: Object.freeze(["h264", "aac", "vp9", "opus"])
  }),
  hls: Object.freeze({
    data_kind: "media-stream-manifest",
    extensions: Object.freeze(["m3u8"]),
    mimes: Object.freeze(["application/vnd.apple.mpegurl", "application/x-mpegurl"]),
    codecs: Object.freeze(["h264", "aac"])
  }),
  dash: Object.freeze({
    data_kind: "media-stream-manifest",
    extensions: Object.freeze(["mpd"]),
    mimes: Object.freeze(["application/dash+xml"]),
    codecs: Object.freeze(["h264", "aac", "vp9", "opus"])
  })
});

// DRM の key system・方式を示す語。codecs や key_system にこれを含めば対象外とする（#65 の方針）。
const DRM_MARKERS = Object.freeze(["widevine", "playready", "fairplay", "clearkey", "com.apple.fps"]);

// コーデックの族名から正規名への対応表（例: avc1.640028 → h264）
const CODEC_CANONICAL = Object.freeze({
  avc1: "h264",
  avc3: "h264",
  h264: "h264",
  hvc1: "hevc",
  hev1: "hevc",
  hevc: "hevc",
  vp9: "vp9",
  vp09: "vp9",
  av1: "av1",
  av01: "av1",
  mp4a: "aac",
  aac: "aac",
  opus: "opus"
});

// 拡張子から形式への対応表（MEDIA_FORMATS から作る）
const EXTENSION_FORMAT = buildLookup("extensions");
// MIME から形式への対応表（MEDIA_FORMATS から作る）
const MIME_FORMAT = buildLookup("mimes");

/*
{
  "責務": "MEDIA_FORMATS の指定キー（extensions または mimes）から、値から形式名への対応表を作る",
  "処理": [ "各形式の値の配列を順に走査する", "値をキー、形式名を値とするオブジェクトに入れる" ],
  "引数": { "field": "対応表を作る元のキー名（extensions または mimes）" },
  "戻り値": { "lookup": "値から形式名への凍結済みオブジェクト" },
  "補足": [ "プロトタイプを持たないオブジェクトにし、Object.prototype の名前を誤認しないようにする" ]
}
*/
function buildLookup(field) {
  // 結果はプロトタイプを持たないオブジェクトにする
  const lookup = Object.create(null);
  for (const [format, spec] of Object.entries(MEDIA_FORMATS)) {
    for (const value of spec[field]) lookup[value] = format;
  }
  return Object.freeze(lookup);
}

/*
{
  "責務": "候補の値が文字列かを確かめ、拡張子として正規化する",
  "処理": [ "文字列でなければ null を返す", "前後の空白を除き、小文字にし、先頭のドットを外す", "空なら null を返す" ],
  "引数": { "value": "拡張子の候補（任意の型）" },
  "戻り値": { "extension": "正規化した拡張子（ドットなし）。判定できなければ null" }
}
*/
function normalizeExtension(value) {
  if (typeof value !== "string") return null;
  const ext = value.trim().toLowerCase().replace(/^\./, "");
  return ext === "" ? null : ext;
}

/*
{
  "責務": "URL のパス部分から拡張子を取り出す",
  "処理": [ "絶対 URL なら pathname を使い、クエリと fragment を除く", "解析できなければ ? と # より前を使う", "末尾の拡張子を小文字で返す" ],
  "引数": { "url": "候補の URL 文字列" },
  "戻り値": { "extension": "小文字の拡張子（ドットなし）。無ければ null" }
}
*/
function extensionOf(url) {
  if (typeof url !== "string") return null;
  let path = url;
  try {
    // 絶対 URL なら pathname だけを使う
    path = new URL(url).pathname;
  } catch {
    // 相対やスキーム無しの URL は、クエリと fragment を取り除いて扱う
    path = url.split(/[?#]/)[0];
  }
  const match = /\.([A-Za-z0-9]+)$/.exec(path);
  return match ? match[1].toLowerCase() : null;
}

/*
{
  "責務": "MIME の値を、パラメータを除いた小文字の形にする",
  "処理": [ "文字列でなければ null を返す", "; より前を取り、前後の空白を除き、小文字にする", "空なら null を返す" ],
  "引数": { "value": "候補の mime（任意の型）" },
  "戻り値": { "mime": "正規化した MIME（例: video/mp4）。判定できなければ null" }
}
*/
function normalizeMime(value) {
  if (typeof value !== "string") return null;
  const mime = value.split(";")[0].trim().toLowerCase();
  return mime === "" ? null : mime;
}

/*
{
  "責務": "codecs の指定を個々のコーデック文字列の配列にする",
  "処理": [ "undefined と null は空配列にする", "文字列はカンマで分ける", "配列はそのまま文字列要素だけを使う", "それ以外は文字列にして 1 要素とする（文字列化できない値は対応外として null を返す）", "前後の空白を除き、空要素は捨てる" ],
  "引数": { "codecs": "候補の codecs（文字列・配列・任意）" },
  "戻り値": { "tokens": "空でないコーデック文字列の配列。文字列化できない値は null（対応外扱い）" },
  "エラー": "例外は投げない（Object.create(null) など String() で変換できない値は null を返す）"
}
*/
function splitCodecs(codecs) {
  if (codecs === undefined || codecs === null) return [];
  let raw;
  if (typeof codecs === "string") raw = codecs.split(",");
  else if (Array.isArray(codecs)) raw = codecs.filter((v) => typeof v === "string");
  else {
    // 文字列化できない値（Object.create(null) など）は例外にせず、対応外として扱う
    try {
      raw = [String(codecs)];
    } catch {
      return null;
    }
  }
  return raw.map((s) => s.trim()).filter((s) => s !== "");
}

/*
{
  "責務": "コーデック文字列（例: avc1.640028）を正規名（例: h264）にする",
  "処理": [ "ドットより前の族名を小文字で取り出す", "CODEC_CANONICAL にあれば正規名にする", "無ければ族名をそのまま返す（対応表に無いものは対応外になる）" ],
  "引数": { "token": "個々のコーデック文字列" },
  "戻り値": { "codec": "正規化したコーデック名" }
}
*/
function canonicalCodec(token) {
  const family = token.split(".")[0].trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CODEC_CANONICAL, family) ? CODEC_CANONICAL[family] : family;
}

/*
{
  "責務": "候補が DRM（key system）の指定を含むかを判定する",
  "処理": [ "codecs と key_system の文字列を小文字にする", "DRM_MARKERS のいずれかを含めば真とする" ],
  "引数": { "candidate": "判定する候補オブジェクト" },
  "戻り値": { "drm": "DRM 指定があれば true、無ければ false" },
  "補足": [ "key_system は任意項目。文字列でない場合は無視する" ]
}
*/
function hasDrm(candidate) {
  const texts = [];
  if (typeof candidate.codecs === "string") texts.push(candidate.codecs);
  if (Array.isArray(candidate.codecs)) texts.push(...candidate.codecs.filter((v) => typeof v === "string"));
  if (typeof candidate.key_system === "string") texts.push(candidate.key_system);
  return texts.some((t) => {
    const lower = t.toLowerCase();
    return DRM_MARKERS.some((marker) => lower.includes(marker));
  });
}

/*
{
  "責務": "候補の拡張子・mime から形式を決め、食い違いがあれば mismatch とする",
  "処理": [
    "URL の拡張子、extension 欄、mime のそれぞれを対応表で形式にする",
    "対応表に無いものは判定に使わない",
    "異なる形式が 2 つ以上あれば mismatch にする",
    "形式は URL の拡張子、extension、mime の順で最初に見つかったものを使う"
  ],
  "引数": { "candidate": "判定する候補オブジェクト" },
  "戻り値": { "result": "{ format, mismatch }。format は形式名、判定できなければ unknown。mismatch が真なら format は unknown" }
}
*/
function resolveFormat(candidate) {
  const sources = [
    EXTENSION_FORMAT[extensionOf(candidate.url)],
    EXTENSION_FORMAT[normalizeExtension(candidate.extension)],
    MIME_FORMAT[normalizeMime(candidate.mime)]
  ];
  const known = sources.filter((f) => f !== undefined);
  const distinct = [...new Set(known)];
  // 異なる形式が混ざる時は食い違いとして扱い、形式は決めない
  if (distinct.length > 1) return { format: "unknown", mismatch: true };
  return { format: distinct.length === 1 ? distinct[0] : "unknown", mismatch: false };
}

/*
{
  "責務": "候補のコーデックが、判定された形式の対応表に全て含まれるかを判定する",
  "処理": [ "codecs を個々の文字列に分ける（文字列化できなければ false）", "各コーデックを正規名にする", "形式の codecs に含まれない物が 1 つでもあれば false" ],
  "引数": {
    "format": "MEDIA_FORMATS のキー",
    "codecs": "候補の codecs（任意）"
  },
  "戻り値": { "supported": "全てのコーデックが対応していれば true。codecs が無ければ true" }
}
*/
function codecsSupported(format, codecs) {
  const allowed = MEDIA_FORMATS[format].codecs;
  const tokens = splitCodecs(codecs);
  // 文字列化できない codecs は対応外とする
  if (tokens === null) return false;
  return tokens.every((token) => allowed.includes(canonicalCodec(token)));
}

/*
{
  "責務": "動画候補の形式・対応可否・データ種別・理由を判定する純粋関数",
  "処理": [
    "candidate がプレーンなオブジェクトか確かめる",
    "DRM 指定があれば drm-out-of-scope にする",
    "拡張子と mime の食い違いがあれば mismatch にする",
    "形式が判定できなければ unsupported-format にする",
    "codecs が形式の対応表から外れていれば unsupported-codec にする",
    "それ以外は supported にする",
    "data_kind は形式の種別（manifest なら media-stream-manifest）から決める"
  ],
  "引数": {
    "candidate": "{ url, mime, extension, codecs?, key_system? } の形のオブジェクト。url は文字列、extension と mime は文字列か省略"
  },
  "戻り値": {
    "classification": "{ format: mp4/webm/mov/mkv/hls/dash/unknown, supported: 真偽, data_kind: video-file / media-stream-manifest / null（不明時）, reason: 判定理由, mismatch: 真偽 }（オブジェクトをそのまま返す）"
  },
  "エラー": { "TypeError": "candidate がプレーンなオブジェクトでない場合" },
  "補足": [
    "reason は supported / drm-out-of-scope / mismatch / unsupported-format / unsupported-codec のいずれか",
    "食い違いがある場合は安全側に倒し、supported を false にする",
    "画像・動画データの取得やデコードは行わない"
  ]
}
*/
export function classifyMedia(candidate) {
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new TypeError("candidate はオブジェクトである必要があります");
  }

  // DRM は形式や食い違いより優先して対象外にする
  const drm = hasDrm(candidate);
  const { format, mismatch } = resolveFormat(candidate);
  const dataKind = format === "unknown" ? null : MEDIA_FORMATS[format].data_kind;

  let reason;
  if (drm) reason = "drm-out-of-scope";
  else if (mismatch) reason = "mismatch";
  else if (format === "unknown") reason = "unsupported-format";
  else if (!codecsSupported(format, candidate.codecs)) reason = "unsupported-codec";
  else reason = "supported";

  return {
    format,
    supported: reason === "supported",
    data_kind: dataKind,
    reason,
    mismatch
  };
}
