// 検索結果ページの解析部品。HTML 解析器を使わず、正規表現と字句的な走査だけで結果ブロックを取り出す。
// ネットワークには接続しない。

/*
{
  "責務": { "getAttr": "開始タグの属性文字列から、指定した属性の値を取り出す" },
  "処理": [
    "属性名の前が空白か先頭であることを条件に、name=\"...\" '...' 無引用の値を探す",
    "見つかった値を返し、無ければ null を返す"
  ],
  "引数": {
    "attrs": "開始タグの属性部分（タグ名の後ろ、> の前）",
    "name": "取り出す属性名（小文字の定数のみを渡す）"
  },
  "戻り値": { "value": "属性値の文字列（デコード前）または null" },
  "補足": [ "data-href などの別名は一致させない" ]
}
*/
function getAttr(attrs, name) {
  const re = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+))", "i");
  const m = re.exec(attrs);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}

/*
{
  "責務": { "hasClass": "開始タグの class 属性に指定したクラス名が単語として含まれるかを判定する" },
  "処理": [
    "class 属性を空白で分割する",
    "完全一致するトークンがあるかを調べる"
  ],
  "引数": {
    "attrs": "開始タグの属性部分",
    "cls": "判定するクラス名"
  },
  "戻り値": { "result": "含まれるなら true、無ければ false" },
  "補足": [ "result__a と result は別のトークンとして扱う" ]
}
*/
function hasClass(attrs, cls) {
  const value = getAttr(attrs, "class");
  return value !== null && value.split(/\s+/).includes(cls);
}

// 名前付き文字実体の対応表（Map を使い、Object.prototype の名前と混同しない）
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", "\""],
  ["apos", "'"],
  ["nbsp", " "]
]);

/*
{
  "責務": { "decodeEntities": "HTML の文字実体参照を 1 パスで元の文字に戻す" },
  "処理": [
    "&name; と &#NN; &#xHH; の形を 1 回だけ置換する",
    "知らない名前や範囲外のコードポイントは元の文字列のまま残す"
  ],
  "引数": { "text": "実体参照を含む文字列" },
  "戻り値": { "result": "デコード後の文字列" },
  "補足": [ "&amp;lt; は &lt; になり、二重にはデコードしない" ]
}
*/
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    const named = NAMED_ENTITIES.get(body.toLowerCase());
    return named ?? whole;
  });
}

/*
{
  "責務": { "toText": "HTML の断片から表示用のテキストを取り出す" },
  "処理": [
    "タグを除去する",
    "文字実体参照をデコードする",
    "連続する空白を 1 つにまとめ、前後を取り除く"
  ],
  "引数": { "fragment": "HTML の断片文字列" },
  "戻り値": { "text": "表示用の文字列" },
  "補足": [ "タグの境界は空文字で連結するため、単語の間は空白の有無に従う" ]
}
*/
function toText(fragment) {
  return decodeEntities(fragment.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/*
{
  "責務": { "findElementByClass": "テキスト中で、指定したクラスを持つ要素の内側の HTML を取り出す" },
  "処理": [
    "対象タグの開始タグを順に探し、class にクラス名を持つものを選ぶ",
    "開始タグの直後から、同じタグ名の最初の終了タグまでを内側とする",
    "終了タグが無ければ文字列の末尾までを内側とする"
  ],
  "引数": {
    "text": "検索対象の HTML 文字列",
    "tagPattern": "タグ名の正規表現の選択肢（例: \"a|div|span\"）",
    "cls": "探すクラス名"
  },
  "戻り値": { "inner": "要素の内側の HTML 文字列、見つからない時は null" },
  "補足": [ "開始タグを消費せずに探すため、外側の要素が内側の要素を隠さない" ]
}
*/
function findElementByClass(text, tagPattern, cls) {
  for (const open of text.matchAll(new RegExp("<(" + tagPattern + ")\\b([^>]*)>", "gi"))) {
    if (!hasClass(open[2], cls)) continue;
    const start = open.index + open[0].length;
    const close = new RegExp("<\\/" + open[1] + "\\s*>", "i").exec(text.slice(start));
    return { inner: close ? text.slice(start, start + close.index) : text.slice(start) };
  }
  return null;
}

/*
{
  "責務": { "firstMatch": "全一致の中から条件を満たす最初の一致を返す" },
  "処理": [
    "matchAll で一致を順に調べる",
    "pred が true を返した最初の一致を返す"
  ],
  "引数": {
    "text": "検索対象の文字列",
    "re": "g フラグ付きの正規表現",
    "pred": "一致オブジェクトを受け取り、採用するかを返す関数"
  },
  "戻り値": { "match": "一致オブジェクト、無ければ null" }
}
*/
function firstMatch(text, re, pred) {
  for (const m of text.matchAll(re)) {
    if (pred(m)) return m;
  }
  return null;
}

/*
{
  "責務": { "splitBlocks": "指定したタグで、判定関数を満たす開始タグごとに HTML を結果ブロックへ分ける" },
  "処理": [
    "対象タグの開始タグを順に探し、判定関数が true を返すものの位置を集める",
    "各開始位置から次の開始位置の直前までを 1 ブロックとする",
    "最後のブロックは文字列の末尾まで取る"
  ],
  "引数": {
    "html": "検索結果ページの HTML 文字列",
    "tag": "結果ブロックのタグ名（小文字）",
    "isBlock": "開始タグの属性文字列を受け取り、結果ブロックなら true を返す関数"
  },
  "戻り値": { "blocks": "ブロック文字列の配列（出現順）" },
  "補足": [ "ブロックの入れ子は考慮しない。次のブロック開始までを 1 ブロックとみなす" ]
}
*/
function splitBlocks(html, tag, isBlock) {
  const starts = [];
  for (const m of html.matchAll(new RegExp("<" + tag + "\\b([^>]*)>", "gi"))) {
    if (isBlock(m[1])) starts.push(m.index);
  }
  return starts.map((start, i) =>
    html.slice(start, i + 1 < starts.length ? starts[i + 1] : html.length)
  );
}

/*
{
  "責務": { "toHttpUrl": "文字列を絶対 URL に解決し、http または https のものだけ返す" },
  "処理": [
    "new URL で base を基準に解決する",
    "protocol が http: か https: の時だけ URL を返す",
    "解析できない文字列は null にする"
  ],
  "引数": {
    "raw": "絶対または相対の URL 文字列",
    "base": "相対 URL の基準となる URL 文字列"
  },
  "戻り値": { "url": "URL オブジェクト、または null" }
}
*/
function toHttpUrl(raw, base) {
  try {
    const u = new URL(raw, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/*
{
  "責務": { "unwrapDuckDuckGo": "DuckDuckGo の /l/ 転送 URL から uddg の宛先を取り出す" },
  "処理": [
    "DuckDuckGo ドメインの /l/ でなければ undefined を返す（転送ではない）",
    "uddg パラメータを取り出す。無い・空なら null を返す",
    "取り出した値を宛先として返す"
  ],
  "引数": { "u": "解決済みの URL オブジェクト" },
  "戻り値": { "target": "宛先文字列、転送ではない場合は undefined、扱えない場合は null" }
}
*/
function unwrapDuckDuckGo(u) {
  if (!/(^|\.)duckduckgo\.com$/.test(u.hostname) || u.pathname !== "/l/") return undefined;
  const target = u.searchParams.get("uddg");
  return target ? target : null;
}

/*
{
  "責務": { "unwrapBing": "Bing の /ck/a 転送 URL から宛先を取り出す" },
  "処理": [
    "Bing ドメインの /ck/a でなければ undefined を返す",
    "u パラメータを取り出す。無ければ null を返す",
    "a1 で始まる値は後続の base64url を復号して宛先にする",
    "それ以外の値はそのまま宛先にする"
  ],
  "引数": { "u": "解決済みの URL オブジェクト" },
  "戻り値": { "target": "宛先文字列、転送ではない場合は undefined、扱えない場合は null" },
  "補足": [ "復号結果が URL として不正なら、呼び出し側で除外される" ]
}
*/
function unwrapBing(u) {
  if (!/(^|\.)bing\.com$/.test(u.hostname) || u.pathname !== "/ck/a") return undefined;
  const p = u.searchParams.get("u");
  if (!p) return null;
  if (!p.startsWith("a1")) return p;
  const b64 = p.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}

/*
{
  "責務": { "unwrapGoogle": "Google の /url 転送 URL から q の宛先を取り出す" },
  "処理": [
    "Google ドメインの /url でなければ undefined を返す",
    "q パラメータを取り出す。無い・空なら null を返す"
  ],
  "引数": { "u": "解決済みの URL オブジェクト" },
  "戻り値": { "target": "宛先文字列、転送ではない場合は undefined、扱えない場合は null" }
}
*/
function unwrapGoogle(u) {
  if (!/(^|\.)google\.[a-z.]+$/.test(u.hostname) || u.pathname !== "/url") return undefined;
  const target = u.searchParams.get("q");
  return target ? target : null;
}

/*
{
  "責務": { "unwrapYahoo": "Yahoo の r.search.yahoo.com 転送 URL から RU の宛先を取り出す" },
  "処理": [
    "Yahoo ドメインかつ経路に /RU= を含まなければ undefined を返す",
    "/RU= の後ろの値を取り出し、decodeURIComponent で復元する",
    "取り出せない・復元できない場合は null を返す"
  ],
  "引数": { "u": "解決済みの URL オブジェクト" },
  "戻り値": { "target": "宛先文字列、転送ではない場合は undefined、扱えない場合は null" }
}
*/
function unwrapYahoo(u) {
  if (!/(^|\.)yahoo\.(com|co\.jp)$/.test(u.hostname) || !u.pathname.includes("/RU=")) return undefined;
  const m = /\/RU=([^/]+)/.exec(u.pathname);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/*
{
  "責務": { "extractDuckDuckGo": "DuckDuckGo の 1 結果ブロックからリンク・タイトル・抜粋を取り出す" },
  "処理": [
    "class に result__a を持つ a 要素を探し、href とテキストを取る",
    "class に result__snippet を持つ要素があれば、そのテキストを抜粋にする"
  ],
  "引数": { "block": "1 結果ブロックの HTML 文字列" },
  "戻り値": { "item": "{ href, title, snippet } または、リンクが無い時は null" }
}
*/
function extractDuckDuckGo(block) {
  const link = firstMatch(block, /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (m) => hasClass(m[1], "result__a"));
  if (!link) return null;
  const snippet = findElementByClass(block, "a|div|span", "result__snippet");
  return {
    href: getAttr(link[1], "href"),
    title: toText(link[2]),
    snippet: snippet ? toText(snippet.inner) : ""
  };
}

/*
{
  "責務": { "extractBing": "Bing の 1 結果ブロック（li.b_algo）からリンク・タイトル・抜粋を取り出す" },
  "処理": [
    "h2 の直後にある a 要素から href とテキストを取る",
    "最初の p 要素のテキストを抜粋にする"
  ],
  "引数": { "block": "1 結果ブロックの HTML 文字列" },
  "戻り値": { "item": "{ href, title, snippet } または、リンクが無い時は null" }
}
*/
function extractBing(block) {
  const link = /<h2\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a\s*>/i.exec(block);
  if (!link) return null;
  const p = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/i.exec(block);
  return {
    href: getAttr(link[1], "href"),
    title: toText(link[2]),
    snippet: p ? toText(p[1]) : ""
  };
}

/*
{
  "責務": { "extractGoogle": "Google の 1 結果ブロック（div.g）からリンク・タイトル・抜粋を取り出す" },
  "処理": [
    "h3 を含む a 要素を探し、href を取る",
    "タイトルは h3 のテキストにする",
    "class に VwiC3b を持つ要素があれば、そのテキストを抜粋にする"
  ],
  "引数": { "block": "1 結果ブロックの HTML 文字列" },
  "戻り値": { "item": "{ href, title, snippet } または、リンクが無い時は null" },
  "補足": [ "抜粋要素の入れ子は 1 段までを想定する" ]
}
*/
function extractGoogle(block) {
  const link = firstMatch(block, /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (m) => /<h3\b/i.test(m[2]));
  if (!link) return null;
  const h3 = /<h3\b[^>]*>([\s\S]*?)<\/h3\s*>/i.exec(link[2]);
  const snippet = findElementByClass(block, "div|span", "VwiC3b");
  return {
    href: getAttr(link[1], "href"),
    title: h3 ? toText(h3[1]) : toText(link[2]),
    snippet: snippet ? toText(snippet.inner) : ""
  };
}

/*
{
  "責務": { "extractYahoo": "Yahoo の 1 結果ブロック（div.algo）からリンク・タイトル・抜粋を取り出す" },
  "処理": [
    "h3 の直後にある a 要素から href とテキストを取る",
    "最初の p 要素のテキストを抜粋にする"
  ],
  "引数": { "block": "1 結果ブロックの HTML 文字列" },
  "戻り値": { "item": "{ href, title, snippet } または、リンクが無い時は null" }
}
*/
function extractYahoo(block) {
  const link = /<h3\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a\s*>/i.exec(block);
  if (!link) return null;
  const p = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/i.exec(block);
  return {
    href: getAttr(link[1], "href"),
    title: toText(link[2]),
    snippet: p ? toText(p[1]) : ""
  };
}

// 対応するエンジンの設定。base は相対 URL の基準、ownHost は検索エンジン自身のホストの判定、
// findBlocks は結果ブロックの切り出し、extract は 1 ブロックの抽出、unwrap は転送 URL の展開。
const ENGINES = new Map([
  ["duckduckgo", {
    base: "https://duckduckgo.com/",
    ownHost: /(^|\.)duckduckgo\.com$/,
    findBlocks: (html) => splitBlocks(html, "div", (attrs) => hasClass(attrs, "result") && !hasClass(attrs, "result--ad")),
    extract: extractDuckDuckGo,
    unwrap: unwrapDuckDuckGo
  }],
  ["bing", {
    base: "https://www.bing.com/",
    ownHost: /(^|\.)bing\.com$/,
    findBlocks: (html) => splitBlocks(html, "li", (attrs) => hasClass(attrs, "b_algo")),
    extract: extractBing,
    unwrap: unwrapBing
  }],
  ["google", {
    base: "https://www.google.com/",
    ownHost: /(^|\.)google\.[a-z.]+$/,
    findBlocks: (html) => splitBlocks(html, "div", (attrs) => hasClass(attrs, "g")),
    extract: extractGoogle,
    unwrap: unwrapGoogle
  }],
  ["yahoo", {
    base: "https://search.yahoo.com/",
    ownHost: /(^|\.)yahoo\.(com|co\.jp)$/,
    findBlocks: (html) => splitBlocks(html, "div", (attrs) => hasClass(attrs, "algo")),
    extract: extractYahoo,
    unwrap: unwrapYahoo
  }]
]);

/*
{
  "責務": { "normalizeResultUrl": "結果のリンクを、利用できる絶対 http(s) URL に正規化する" },
  "処理": [
    "href の実体参照をデコードし、基準 URL で絶対 URL にする。http/https 以外は除外する",
    "エンジンの転送 URL なら宛先を取り出す。扱えなければ除外する",
    "宛先を再度 http/https として検査する",
    "検索エンジン自身のホストへのリンクは結果ではないとして除外する"
  ],
  "引数": {
    "href": "a 要素の href 属性値（デコード前）",
    "engine": "ENGINES の設定オブジェクト"
  },
  "戻り値": { "url": "正規化後の URL 文字列、除外する時は null" }
}
*/
function normalizeResultUrl(href, engine) {
  if (typeof href !== "string" || href.trim() === "") return null;
  const first = toHttpUrl(decodeEntities(href.trim()), engine.base);
  if (!first) return null;
  const target = engine.unwrap(first);
  if (target === null) return null;
  const finalUrl = target === undefined ? first : toHttpUrl(target, engine.base);
  if (!finalUrl) return null;
  if (engine.ownHost.test(finalUrl.hostname)) return null;
  return finalUrl.href;
}

/*
{
  "責務": { "parseSearchResults": "検索結果ページの HTML から、エンジン別に結果の配列を取り出す（純粋関数）" },
  "処理": [
    "engine が未知なら UNKNOWN_ENGINE、html が文字列でなければ INVALID_HTML を返す",
    "エンジンの結果ブロックを切り出し、ブロックごとにリンク・タイトル・抜粋を取る",
    "URL を正規化し、扱えないものは除外する",
    "残った結果に 1 から始まる rank を付ける",
    "0 件なら warnings に仕様変更の可能性を書く"
  ],
  "引数": {
    "engine": "\"duckduckgo\" | \"bing\" | \"google\" | \"yahoo\"",
    "html": "取得済みの検索結果 HTML 文字列"
  },
  "戻り値": {
    "result": "{ ok:true, results:[{rank,title,url,snippet}], warnings:[string] }、失敗時は { ok:false, reason }"
  },
  "エラー": {
    "UNKNOWN_ENGINE": "engine が 4 種のいずれでもない",
    "INVALID_HTML": "html が文字列ではない"
  },
  "補足": [
    "ネットワークには接続しない",
    "正規表現による抽出のため、属性値に > を含む場合などは取りこぼす",
    "title・snippet が見つからない結果は空文字にする"
  ]
}
*/
export function parseSearchResults(engine, html) {
  if (!ENGINES.has(engine)) return { ok: false, reason: "UNKNOWN_ENGINE" };
  if (typeof html !== "string") return { ok: false, reason: "INVALID_HTML" };
  const config = ENGINES.get(engine);

  const results = [];
  for (const block of config.findBlocks(html)) {
    const item = config.extract(block);
    if (!item) continue;
    const url = normalizeResultUrl(item.href, config);
    if (url === null) continue;
    results.push({ rank: results.length + 1, title: item.title, url, snippet: item.snippet });
  }

  const warnings = [];
  if (results.length === 0) {
    warnings.push("NO_RESULTS: 結果が0件です。エンジン（" + engine + "）の HTML 仕様が変わった可能性があります");
  }
  return { ok: true, results, warnings };
}
