const DEFAULT_MAX_BLOCK_BYTES = 1024 * 1024;

// 属性値に ld+json を持つ script タグのブロックを非貪欲に拾う正規表現
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
// TYPE_ATTR_RE は属性名 type の前に空白（または属性の先頭）を要求し、data-type などの別属性を除外する
const TYPE_ATTR_RE = /(?:^|\s)type\s*=\s*(?:"\s*application\/ld\+json\s*"|'\s*application\/ld\+json\s*'|application\/ld\+json(?=[\s>\/]|$))/i;

/**
 * {
 *   "責務": "JSON-LDのオブジェクトから @type を取り出す",
 *   "処理": "@type が文字列なら単体、配列なら全て、無ければ null を返す",
 *   "引数": "node: 解析済みの値",
 *   "戻り値": "string | string[] | null"
 * }
 */
function readType(node) {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return null;
  const t = node["@type"];
  if (typeof t === "string") return t;
  if (Array.isArray(t)) return t.filter((x) => typeof x === "string");
  return null;
}

/**
 * {
 *   "責務": "HTML文字列からJSON-LDブロックを抽出して解析する",
 *   "処理": "script要素を正規表現で拾い、サイズ検査後にJSON.parseする。@graphは展開する。失敗は errors に記録する",
 *   "引数": "html: HTML文字列, options.maxBlockBytes: 1ブロックの上限バイト数(既定1MB)",
 *   "戻り値": "{ ok:true, items:[{index,type,data}], errors:[{index,reason}] } または { ok:false, reason }",
 *   "補足": "正規表現による抽出で完全なHTMLパーサーではない。index はJSON-LDブロックの出現順(0始まり)"
 * }
 */
export function extractJsonLd(html, options = {}) {
  if (typeof html !== "string") {
    return { ok: false, reason: "html must be a string" };
  }
  const max = Number.isFinite(options?.maxBlockBytes)
    ? options.maxBlockBytes
    : DEFAULT_MAX_BLOCK_BYTES;
  const items = [];
  const errors = [];
  let index = 0;
  for (const m of html.matchAll(SCRIPT_RE)) {
    if (!TYPE_ATTR_RE.test(m[1])) continue;
    const i = index++;
    const body = m[2];
    if (Buffer.byteLength(body, "utf8") > max) {
      errors.push({ index: i, reason: `block exceeds maxBlockBytes (${max})` });
      continue;
    }
    let data;
    try {
      data = JSON.parse(body.trim());
    } catch (e) {
      errors.push({ index: i, reason: `invalid JSON: ${e.message}` });
      continue;
    }
    const roots = Array.isArray(data) ? data : [data];
    for (const root of roots) {
      const graph = root !== null && typeof root === "object" ? root["@graph"] : undefined;
      if (Array.isArray(graph)) {
        for (const node of graph) items.push({ index: i, type: readType(node), data: node });
      } else {
        items.push({ index: i, type: readType(root), data: root });
      }
    }
  }
  return { ok: true, items, errors };
}
