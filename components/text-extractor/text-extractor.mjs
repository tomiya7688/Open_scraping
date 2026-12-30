// 取得済み HTML から本文・項目のテキストを、出典（要素パス・開始オフセット）付きで取り出す。
// 正規表現による簡易解析で、HTML の完全な仕様準拠の解析はしない。

// 入力 HTML の上限（UTF-8 バイト数）。256KiB。
const MAX_HTML_BYTES = 256 * 1024;

// 空要素（子を持たず、閉じタグも無い要素）
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"
]);

// 行の区切りとしない文中の要素（前後のテキストを 1 つのブロックに含める）
const INLINE_TAGS = new Set([
  "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "font", "i", "ins", "kbd",
  "label", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var"
]);

// 中身を本文として扱わない要素（中身のテキストを読み飛ばす）
const SKIP_TAGS = new Set(["head", "noscript", "template"]);

// 中身を生のテキストとして読み、閉じタグまで読み飛ばす要素
const RAW_TAGS = new Set(["script", "style"]);

// 文字実体参照のうち、名前で指定するもの
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", "\""],
  ["apos", "'"],
  ["nbsp", "\u00a0"]
]);

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "decodeEntities": "文字実体参照（名前・10進・16進）を文字に戻す" },
  "処理": [
    "&名前; と &#数値; と &#x数値; の形を探す",
    "名前は既知のものだけ戻し、数値はコードポイントとして戻す",
    "解釈できないものは元の文字列のまま残す"
  ],
  "引数": { "raw": "実体参照を含む生の文字列" },
  "戻り値": { "result": "戻した文字列" },
  "補足": [ "未知の名前や範囲外の数値は書き換えない" ]
}
*/
function decodeEntities(raw) {
  return raw.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      // 0 や Unicode の範囲外は解釈しない
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES.has(body) ? NAMED_ENTITIES.get(body) : match;
  });
}

/*
{
  "責務": { "extractBlocks": "HTML 文字列を走査し、テキストのブロックを出典付きの配列にする" },
  "処理": [
    "< を探し、コメント・宣言・開始タグ・終了タグのいずれかとして読む。読めない < は文字として扱う",
    "タグの前までのテキストを、現在のブロックへ連結する",
    "インライン以外のタグの境界でブロックを確定する",
    "SKIP_TAGS の中と RAW_TAGS の中身は本文に含めない",
    "ブロックの出典は、最初の非空白文字を含んでいた要素のパスと、その文字の入力上の位置にする"
  ],
  "引数": { "html": "解析する HTML 文字列（上限チェック済み）" },
  "戻り値": { "result": "{ text, path, offset } の配列。text は空白を 1 つにまとめた本文" },
  "補足": [
    "パスは html[1]/body[1]/p[2] の形で、同じタグの兄弟の 1 始まりの番号を付ける",
    "offset は UTF-16 のコード単位による入力文字列上の位置",
    "タグの属性値の中の > は未対応で、最初の > をタグの終わりとみなす",
    "終了タグが開いていない要素と一致しない場合は無視する"
  ]
}
*/
function extractBlocks(html) {
  const n = html.length;
  // 確定したテキストのブロック
  const blocks = [];
  // 開いている要素の stack。先頭は文書の根（タグ無し）
  const stack = [{ tag: "", seg: "", counts: new Map(), skip: false }];
  // SKIP 要素の中にいる間は 1 以上
  let skipCount = 0;
  // 作成中のブロック（raw は連結した生テキスト、offset は最初の非空白文字の位置、path はその要素のパス）
  let pending = { raw: "", offset: -1, path: "" };
  // 次の > の位置のキャッシュ（-2 は未計算、-1 は以後無し）
  let gtCache = -2;
  // 本文の未処理の開始位置
  let textStart = 0;
  let i = 0;

  /*
  {
    "責務": { "findGt": "位置 pos 以降で最初の > の位置を返す（キャッシュで線形時間にする）" },
    "処理": [ "キャッシュが無効な時だけ indexOf で探す", "pos は単調増加で呼ばれる前提で、キャッシュを使い回す" ],
    "引数": { "pos": "探索を始める位置" },
    "戻り値": { "result": "> の位置。無ければ -1" }
  }
  */
  function findGt(pos) {
    if (gtCache === -1) return -1;
    if (gtCache === -2 || gtCache < pos) gtCache = html.indexOf(">", pos);
    return gtCache;
  }

  /*
  {
    "責務": { "currentPath": "今開いている要素（根を除く）の出典パスを作る" },
    "処理": [ "stack の根以外の seg を / で連結する" ],
    "戻り値": { "result": "パス文字列。要素が無ければ空文字" }
  }
  */
  function currentPath() {
    return stack.slice(1).map((frame) => frame.seg).join("/");
  }

  /*
  {
    "責務": { "flush": "作成中のブロックを確定し、テキストがあれば blocks に積む" },
    "処理": [
      "出典が無い（非空白文字が無かった）ならそのまま捨てる",
      "実体参照を戻し、空白を 1 つにまとめて前後を除く",
      "空でなければ blocks に積み、作成中のブロックを空にする"
    ],
    "副作用": { "blocks": "テキストのブロックを追加する", "pending": "空に戻す" }
  }
  */
  function flush() {
    if (pending.offset >= 0) {
      const text = decodeEntities(pending.raw).replace(/\s+/g, " ").trim();
      if (text !== "") blocks.push({ text, path: pending.path, offset: pending.offset });
    }
    pending = { raw: "", offset: -1, path: "" };
  }

  /*
  {
    "責務": { "addRun": "入力の [start, end) のテキストを作成中のブロックへ連結する" },
    "処理": [
      "SKIP の中なら捨てる",
      "作成中のブロックにまだ出典が無ければ、最初の非空白文字の位置とパスを記録する",
      "生テキストを連結する"
    ],
    "引数": {
      "start": "テキストの開始位置（含む）",
      "end": "テキストの終了位置（含まない）"
    }
  }
  */
  function addRun(start, end) {
    if (skipCount > 0 || start >= end) return;
    const raw = html.slice(start, end);
    if (pending.offset < 0) {
      const found = /\S/.exec(raw);
      if (found) {
        pending.offset = start + found.index;
        pending.path = currentPath();
      }
    }
    pending.raw += raw;
  }

  /*
  {
    "責務": { "classify": "lt の位置の < がどの種類のマークアップかを読む" },
    "処理": [
      "<!-- はコメントとして --> の後まで飛ぶ",
      "<! と <? は宣言として > の後まで飛ぶ",
      "</名前 は終了タグとして読む",
      "<名前 は開始タグとして読み、属性を含めて > の後まで飛ぶ",
      "それ以外は null を返し、< は文字として扱う"
    ],
    "引数": { "lt": "< の位置" },
    "戻り値": { "result": "{ type, next, name, selfClose } または null" },
    "補足": [ "type は comment / decl / start / end のいずれか" ]
  }
  */
  function classify(lt) {
    if (html.startsWith("<!--", lt)) {
      const close = html.indexOf("-->", lt + 4);
      return { type: "comment", next: close < 0 ? n : close + 3 };
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const gt = findGt(lt + 2);
      return { type: "decl", next: gt < 0 ? n : gt + 1 };
    }
    const endRe = /<\/([A-Za-z][A-Za-z0-9-]*)/y;
    endRe.lastIndex = lt;
    const endMatch = endRe.exec(html);
    if (endMatch) {
      const gt = findGt(lt + endMatch[0].length);
      if (gt < 0) return null;
      return { type: "end", next: gt + 1, name: endMatch[1].toLowerCase() };
    }
    const startRe = /<([A-Za-z][A-Za-z0-9-]*)/y;
    startRe.lastIndex = lt;
    const startMatch = startRe.exec(html);
    if (startMatch) {
      const gt = findGt(lt + startMatch[0].length);
      if (gt < 0) return null;
      return {
        type: "start",
        next: gt + 1,
        name: startMatch[1].toLowerCase(),
        selfClose: html[gt - 1] === "/"
      };
    }
    return null;
  }

  /*
  {
    "責務": { "openElement": "開始タグを stack に積み、必要なら生テキストの中身を読み飛ばす" },
    "処理": [
      "インライン以外のタグなら、作成中のブロックを確定する",
      "同じタグの兄弟の番号を数えて seg を作る",
      "空要素と自己終了の要素は積まない",
      "RAW_TAGS の中身は閉じタグの位置まで読み飛ばし、textStart をそこへ進める",
      "SKIP_TAGS は積んで skipCount を増やす"
    ],
    "引数": { "tag": "classify が返した開始タグの情報" },
    "副作用": { "stack": "要素を積む", "skipCount": "SKIP 要素の中なら増やす", "textStart": "生テキストを読み飛ばす時に進める" }
  }
  */
  function openElement(tag) {
    if (!INLINE_TAGS.has(tag.name)) flush();
    if (RAW_TAGS.has(tag.name)) {
      if (tag.selfClose) return;
      // 閉じタグ（大文字小文字を問わない）の位置まで中身を読み飛ばす
      const closeRe = new RegExp("</" + tag.name + "\\s*>", "ig");
      closeRe.lastIndex = tag.next;
      const close = closeRe.exec(html);
      const end = close ? close.index : n;
      textStart = end;
      i = end;
      return;
    }
    if (VOID_TAGS.has(tag.name) || tag.selfClose) return;

    const parent = stack[stack.length - 1];
    const index = (parent.counts.get(tag.name) ?? 0) + 1;
    parent.counts.set(tag.name, index);
    const skip = SKIP_TAGS.has(tag.name);
    if (skip) skipCount += 1;
    stack.push({ tag: tag.name, seg: tag.name + "[" + index + "]", counts: new Map(), skip });
  }

  /*
  {
    "責務": { "closeElement": "終了タグに対応する要素を stack から外す" },
    "処理": [
      "インライン以外のタグなら、作成中のブロックを確定する",
      "stack を上から探し、同じタグの要素があればそこまで外す",
      "外した SKIP 要素の分だけ skipCount を減らす",
      "対応する要素が無ければ何もしない"
    ],
    "引数": { "name": "終了タグの小文字の名前" },
    "副作用": { "stack": "要素を外す", "skipCount": "SKIP 要素を外した分だけ減らす" }
  }
  */
  function closeElement(name) {
    if (!INLINE_TAGS.has(name)) flush();
    for (let j = stack.length - 1; j >= 1; j -= 1) {
      if (stack[j].tag !== name) continue;
      while (stack.length > j) {
        const removed = stack.pop();
        if (removed.skip) skipCount -= 1;
      }
      return;
    }
  }

  // 本文の走査。< の手前までを本文として扱い、タグを処理したら本文の開始位置を進める
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    const tag = classify(lt);
    // タグとして読めない < は文字として扱い、本文の続きにする
    if (tag === null) {
      i = lt + 1;
      continue;
    }
    addRun(textStart, lt);
    textStart = tag.next;
    i = tag.next;
    if (tag.type === "start") openElement(tag);
    else if (tag.type === "end") closeElement(tag.name);
  }
  addRun(textStart, n);
  flush();
  return blocks;
}

/*
{
  "責務": { "extractText": "取得済み HTML から本文のブロックを出典付きで取り出す純粋関数" },
  "処理": [
    "inputs が無い・オブジェクトでない時は invalid_input にする",
    "html が無ければ missing_html、文字列でなければ invalid_html にする",
    "UTF-8 のバイト数が 256KiB を超えるなら input_too_large にする",
    "extractBlocks で blocks を作って返す"
  ],
  "引数": { "inputs": "{ html: HTML 文字列 }" },
  "戻り値": {
    "result": "成功 { ok: true, value: { blocks } }、失敗 { ok: false, reason }。blocks は { text, path, offset } の配列"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "missing_html": "html が無い（null を含む）",
    "invalid_html": "html が文字列でない",
    "input_too_large": "html が 256KiB を超える"
  },
  "補足": [ "ネットワーク・ファイル書込みは行わない" ]
}
*/
export function extractText(inputs) {
  if (inputs === null || typeof inputs !== "object") return fail("invalid_input");
  const html = inputs.html;
  if (html === undefined || html === null) return fail("missing_html");
  if (typeof html !== "string") return fail("invalid_html");
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) return fail("input_too_large");
  return { ok: true, value: { blocks: extractBlocks(html) } };
}
