/*
{
  "責務": "HTML 文字列から Microdata（itemscope・itemtype・itemprop・itemref）の item を取り出す。外部パーサーと I/O を使わない純粋な走査",
  "処理": [
    "入力の型と UTF-8 のバイト数を検査する",
    "簡易的な HTML 走査で要素の木構造と、テキストの位置情報を作る",
    "itemscope を持つ要素を文書順に item として組み立てる",
    "item の上限件数で打ち切り、打ち切った時は truncated を true にする"
  ],
  "補足": "HTML の完全な仕様には従わない。script と style の中身は読み飛ばし、閉じられていない要素は末尾で閉じる"
}
*/

// 入力 HTML の上限（バイト）。256 KiB
const MAX_HTML_BYTES = 256 * 1024;
// 返す item の上限件数
const MAX_ITEMS = 1000;
// 終了タグを持たない要素（開始タグだけで閉じる）
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr"
]);
// 中身をタグとして解釈せず、対応する終了タグまで読み飛ばす要素の終了タグ検索パターン
const RAW_TEXT_END_PATTERNS = new Map([
  ["script", /<\/script[\s/>]/gi],
  ["style", /<\/style[\s/>]/gi]
]);
// 文字参照のうち、よく使う名前付きのもの
const NAMED_ENTITIES = new Map([
  ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", "\""], ["apos", "'"], ["nbsp", "\u00a0"]
]);
// タグ名の先頭になる ASCII 英字
const ASCII_LETTER_RE = /[A-Za-z]/;
// タグ名（英字で始まり、空白・/・> の手前まで）。lastIndex で位置を指定して読む
const TAG_NAME_RE = /[A-Za-z][^\s/>]*/y;
// 属性名を区切る文字
const ATTR_NAME_END_RE = /[\s/>=]/;
// 引用符なしの属性値を区切る文字
const UNQUOTED_VALUE_END_RE = /[\s>]/;
// 空白文字の判定
const SPACE_RE = /\s/;

/*
{
  "責務": { "decodeEntities": "文字参照（名前付きの一部と数値参照）を文字へ戻す" },
  "処理": [
    "& を含まない文字列はそのまま返す",
    "数値参照は code point として文字にし、範囲外なら元の文字列のまま残す",
    "名前付き参照は対応表にあるものだけ置き換える"
  ],
  "引数": { "text": "文字参照を含むかもしれない文字列" },
  "戻り値": { "text": "置き換えた文字列" }
}
*/
function decodeEntities(text) {
  if (!text.includes("&")) return text;
  return text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (whole, body) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = isHex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff) return whole;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES.has(body) ? NAMED_ENTITIES.get(body) : whole;
  });
}

/*
{
  "責務": { "normalizeSpace": "連続する空白を 1 個にし、前後の空白を取り除く" },
  "引数": { "text": "整理する文字列" },
  "戻り値": { "text": "空白を整理した文字列" }
}
*/
function normalizeSpace(text) {
  return text.replace(/\s+/g, " ").trim();
}

/*
{
  "責務": { "splitTokens": "空白区切りの値を配列にする（未指定は空配列）" },
  "引数": { "value": "属性値（未指定の時は undefined）" },
  "戻り値": { "tokens": "空でない要素の配列" }
}
*/
function splitTokens(value) {
  if (value === undefined) return [];
  return value.split(/\s+/).filter((token) => token !== "");
}

/*
{
  "責務": { "createNode": "要素の木構造のノードを作り、親の子に加える" },
  "処理": [
    "親の同名タグの数から XPath 風の位置（例: /div[2]）を作る",
    "親があれば children に加える"
  ],
  "引数": {
    "tag": "小文字のタグ名",
    "attrs": "属性名から値への Map（同名は最初の値）",
    "parent": "親ノード。ルートの時は null"
  },
  "戻り値": { "node": "{ tag, attrs, parent, children, tagCounts, path, textStart, textEnd }" }
}
*/
function createNode(tag, attrs, parent) {
  let path = "";
  if (parent) {
    // 同じ親の下で同名のタグが何番目かを数える
    const count = (parent.tagCounts.get(tag) ?? 0) + 1;
    parent.tagCounts.set(tag, count);
    path = parent.path + "/" + tag + "[" + count + "]";
  }
  const node = {
    tag,
    attrs,
    parent,
    children: [],
    tagCounts: new Map(),
    path,
    textStart: 0,
    textEnd: 0
  };
  if (parent) parent.children.push(node);
  return node;
}

/*
{
  "責務": { "parseAttributes": "開始タグの属性を読み、タグの終わりの位置を返す" },
  "処理": [
    "空白と / は読み飛ばす",
    "属性名は次の区切り文字までとし、必ず 1 文字以上進める",
    "= の後の値は、引用符で囲まれたものと、引用符の無いものの両方を読む",
    "同じ属性名は最初の値を残す"
  ],
  "引数": {
    "html": "入力の HTML 文字列",
    "start": "属性を読み始める位置（タグ名の直後）"
  },
  "戻り値": { "result": "{ attrs: Map, pos: 開始タグの > の次の位置 }" }
}
*/
function parseAttributes(html, start) {
  const attrs = new Map();
  const len = html.length;
  let i = start;
  while (i < len) {
    const c = html[i];
    if (c === ">") return { attrs, pos: i + 1 };
    if (SPACE_RE.test(c) || c === "/") {
      i++;
      continue;
    }

    // 先頭が = の場合も含めて、必ず 1 文字以上を属性名として進める
    let j = i + 1;
    while (j < len && !ATTR_NAME_END_RE.test(html[j])) j++;
    const name = html.slice(i, j).toLowerCase();

    // 名前の後の空白を飛ばし、= があれば値を読む
    let k = j;
    while (k < len && SPACE_RE.test(html[k])) k++;
    let value = "";
    if (html[k] === "=") {
      k++;
      while (k < len && SPACE_RE.test(html[k])) k++;
      const quote = html[k];
      if (quote === "\"" || quote === "'") {
        // 閉じの引用符が無ければ、入力の末尾までを値にする
        const close = html.indexOf(quote, k + 1);
        value = html.slice(k + 1, close < 0 ? len : close);
        i = close < 0 ? len : close + 1;
      } else {
        let m = k;
        while (m < len && !UNQUOTED_VALUE_END_RE.test(html[m])) m++;
        value = html.slice(k, m);
        i = m;
      }
    } else {
      i = j;
    }
    if (!attrs.has(name)) attrs.set(name, decodeEntities(value));
  }
  return { attrs, pos: len };
}

/*
{
  "責務": { "parseTree": "HTML を簡易的に走査し、要素の木構造と全テキストを作る" },
  "処理": [
    "コメント・宣言・処理命令は読み飛ばす",
    "開始タグは要素として積み、終了タグは対応する要素まで閉じる",
    "void 要素は閉じたものとして扱う",
    "script と style の中身は読み飛ばす",
    "テキストは全体の 1 本の文字列に連結し、各要素の範囲を位置で持つ",
    "末尾で開いたままの要素を閉じる"
  ],
  "引数": { "html": "入力の HTML 文字列" },
  "戻り値": { "result": "{ root: ルートノード, text: 全テキストの文字列 }" }
}
*/
function parseTree(html) {
  const len = html.length;
  // 全テキストの断片と、その合計の長さ（要素の範囲の計算に使う）
  const parts = [];
  let textLength = 0;
  const root = createNode("#document", new Map(), null);
  // 開いている要素のスタック（先頭はルート）
  const stack = [root];

  // テキストを文字参照を戻して連結する
  function addText(raw) {
    const decoded = decodeEntities(raw);
    parts.push(decoded);
    textLength += decoded.length;
  }

  // index 以上の位置にある開いた要素を閉じ、テキストの終わりの位置を記録する
  function closeAbove(index) {
    while (stack.length > index) stack.pop().textEnd = textLength;
  }

  let pos = 0;
  while (pos < len) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) {
      addText(html.slice(pos));
      break;
    }
    if (lt > pos) addText(html.slice(pos, lt));
    pos = lt;
    const next = html[pos + 1];

    if (html.startsWith("<!--", pos)) {
      // コメントは --> まで読み飛ばす
      const end = html.indexOf("-->", pos + 4);
      pos = end < 0 ? len : end + 3;
    } else if (next === "!" || next === "?") {
      // 宣言と処理命令は > まで読み飛ばす
      const gt = html.indexOf(">", pos + 1);
      pos = gt < 0 ? len : gt + 1;
    } else if (next === "/") {
      // 終了タグ。対応する開いた要素があれば、その要素まで閉じる
      TAG_NAME_RE.lastIndex = pos + 2;
      const m = TAG_NAME_RE.exec(html);
      const gt = html.indexOf(">", pos + 2);
      pos = gt < 0 ? len : gt + 1;
      if (m) {
        const name = m[0].toLowerCase();
        for (let k = stack.length - 1; k > 0; k--) {
          if (stack[k].tag === name) {
            closeAbove(k);
            break;
          }
        }
      }
    } else if (next !== undefined && ASCII_LETTER_RE.test(next)) {
      // 開始タグ。要素を作り、属性を読む
      TAG_NAME_RE.lastIndex = pos + 1;
      const m = TAG_NAME_RE.exec(html);
      const name = m[0].toLowerCase();
      const parsed = parseAttributes(html, pos + 1 + m[0].length);
      pos = parsed.pos;
      const node = createNode(name, parsed.attrs, stack[stack.length - 1]);
      node.textStart = textLength;
      node.textEnd = textLength;
      if (VOID_TAGS.has(name)) continue;
      stack.push(node);
      const rawEnd = RAW_TEXT_END_PATTERNS.get(name);
      if (rawEnd) {
        // 中身は読まず、終了タグの手前まで飛ばす（終了タグは次の反復で処理する）
        rawEnd.lastIndex = pos;
        const found = rawEnd.exec(html);
        pos = found ? found.index : len;
      }
    } else {
      // < の後が英字でなければ、文字として扱う
      addText("<");
      pos += 1;
    }
  }
  closeAbove(1);
  root.textEnd = textLength;
  return { root, text: parts.join("") };
}

/*
{
  "責務": { "listElements": "木の全要素を文書順（深さ優先の先行順）に並べる" },
  "処理": [ "スタックで子を後ろから積み、先頭から取り出す（再帰を使わない）" ],
  "引数": { "root": "ルートノード" },
  "戻り値": { "elements": "ルートを除く要素ノードの配列" }
}
*/
function listElements(root) {
  const out = [];
  const stack = root.children.slice().reverse();
  while (stack.length > 0) {
    const el = stack.pop();
    out.push(el);
    for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
  }
  return out;
}

/*
{
  "責務": { "readValue": "itemprop の要素から、タグの種類に応じた値を取る" },
  "処理": [
    "meta は content、a と link は href、img は src、time は datetime を取る（無ければ空文字）",
    "それ以外は子孫のテキストを連結し、空白を整理する"
  ],
  "引数": {
    "node": "itemprop を持つ要素ノード",
    "text": "全テキストの文字列"
  },
  "戻り値": { "value": "文字列" }
}
*/
function readValue(node, text) {
  const attrValue = (name) => {
    const v = node.attrs.get(name);
    return v === undefined ? "" : v.trim();
  };
  switch (node.tag) {
    case "meta":
      return attrValue("content");
    case "a":
    case "link":
      return attrValue("href");
    case "img":
      return attrValue("src");
    case "time":
      return attrValue("datetime");
    default:
      return normalizeSpace(text.slice(node.textStart, node.textEnd));
  }
}

/*
{
  "責務": { "addProperty": "properties に名前の値を 1 件追加する" },
  "処理": [
    "名前がまだ無ければ、自身のプロパティとして配列を作る（__proto__ なども安全に扱う）",
    "配列の末尾に値を追加する"
  ],
  "引数": {
    "properties": "プロパティを入れるオブジェクト",
    "name": "itemprop の名前",
    "value": "追加する値"
  },
  "副作用": "properties を書き換える"
}
*/
function addProperty(properties, name, value) {
  if (!Object.hasOwn(properties, name)) {
    Object.defineProperty(properties, name, {
      value: [],
      enumerable: true,
      writable: true,
      configurable: true
    });
  }
  properties[name].push(value);
}

/*
{
  "責務": { "buildItem": "itemscope の要素 1 件から item を組み立てる" },
  "処理": [
    "子要素と itemref で指された要素を、文書順にたどる",
    "入れ子の itemscope は読まず、その子孫も親の properties に入れない",
    "同じ要素は 1 回だけ数える",
    "itemprop を持つ要素の値を、名前ごとに配列へ入れる"
  ],
  "引数": {
    "scope": "itemscope を持つ要素ノード",
    "idMap": "id から要素への Map（最初に現れたもの）",
    "text": "全テキストの文字列"
  },
  "戻り値": { "item": "{ type, properties, source_path }" }
}
*/
function buildItem(scope, idMap, text) {
  const properties = {};
  const visited = new Set();

  // 処理対象の起点は、子要素と itemref の参照先（記述された順）
  const roots = scope.children.slice();
  for (const id of splitTokens(scope.attrs.get("itemref"))) {
    const ref = idMap.get(id);
    if (ref !== undefined && ref !== scope) roots.push(ref);
  }

  // 先頭から順に処理するため、スタックには逆順で積む
  const stack = roots.reverse();
  while (stack.length > 0) {
    const node = stack.pop();
    // 入れ子の itemscope は別 item なので、自身もその子孫も読まない
    if (visited.has(node) || node.attrs.has("itemscope")) continue;
    visited.add(node);

    const names = splitTokens(node.attrs.get("itemprop"));
    if (names.length > 0) {
      const value = readValue(node, text);
      for (const name of names) addProperty(properties, name, value);
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }

  const types = splitTokens(scope.attrs.get("itemtype"));
  return {
    type: types.length > 0 ? types.join(" ") : null,
    properties,
    source_path: scope.path
  };
}

/*
{
  "責務": "HTML 文字列から Microdata の item を文書順に取り出す",
  "処理": [
    "入力が文字列でなければ INVALID_INPUT を返す",
    "UTF-8 で 256 KiB を超える時は TOO_LARGE を返す",
    "HTML を走査して木構造を作り、id の対応表を作る",
    "itemscope の要素を文書順に並べ、先頭 1000 件を item にする",
    "1000 件を超えた時は truncated を true にする"
  ],
  "引数": {
    "html": "HTML 文字列"
  },
  "戻り値": {
    "ok:false": "{ ok: false, reason: \"INVALID_INPUT\" | \"TOO_LARGE\" }",
    "ok:true": "{ ok: true, items: [{ type, properties, source_path }], truncated: boolean }"
  },
  "副作用": "なし（I/O を行わない）",
  "補足": [
    "type は itemtype の値を空白で区切ったもの。無ければ null",
    "属性値は前後の空白を取り除く。テキストは空白を 1 個に整理する",
    "itemprop が itemscope を持つ要素の場合も、親の properties には入れない"
  ]
}
*/
export function extractMicrodata(html) {
  if (typeof html !== "string") return { ok: false, reason: "INVALID_INPUT" };
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) return { ok: false, reason: "TOO_LARGE" };

  const { root, text } = parseTree(html);
  const elements = listElements(root);

  // id から要素への対応表。同じ id は最初の要素を使う
  const idMap = new Map();
  for (const el of elements) {
    const id = el.attrs.get("id");
    if (id !== undefined && id !== "" && !idMap.has(id)) idMap.set(id, el);
  }

  const scopes = elements.filter((el) => el.attrs.has("itemscope"));
  const items = scopes.slice(0, MAX_ITEMS).map((scope) => buildItem(scope, idMap, text));
  return { ok: true, items, truncated: scopes.length > MAX_ITEMS };
}
