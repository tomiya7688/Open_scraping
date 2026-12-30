// 対象の script 要素（属性と本文を正規表現で拾う。HTML の完全な解析はしない）
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
// Next.js が状態を埋め込む script の id
const NEXT_DATA_ID = "__NEXT_DATA__";
// window 変数への代入のうち、対象として認める変数名の一覧（それ以外は無視する）
const WINDOW_ASSIGN_RE = /\bwindow\.(__INITIAL_STATE__|__NUXT__)\s*=\s*/g;
// 代入の有無だけを判定する用（lastIndex を持たないよう g フラグを付けない）
const WINDOW_PROBE_RE = /\bwindow\.(__INITIAL_STATE__|__NUXT__)\s*=/;
// 取り出す本文のバイト数の既定上限（2 MiB）
const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024;

/*
{
  "責務": "属性文字列から指定した属性の値を取り出す",
  "処理": [
    "属性名の前が空白または先頭で、= の後に続く値を探す",
    "ダブルクォート・シングルクォート・引用符なしのいずれにも対応する",
    "値が無ければ null を返す"
  ],
  "引数": {
    "attrs": "<script の開始タグ内の属性文字列",
    "name": "取り出す属性名（小文字で指定する）"
  },
  "戻り値": "属性値の文字列（前後の空白を除く）。属性が無ければ null",
  "補足": "data-id などの別名を誤認しないよう、属性名の前は空白か先頭に限る"
}
*/
function readAttr(attrs, name) {
  const re = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'=<>`]+))", "i");
  const m = re.exec(attrs);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? "").trim();
}

/*
{
  "責務": "script の type 属性が JSON のメディアタイプかどうかを判定する",
  "処理": [
    "パラメータ（; 以降）を除いて小文字にする",
    "application/json と完全一致するかを返す"
  ],
  "引数": { "type": "type 属性の値（null も可）" },
  "戻り値": "application/json なら true、それ以外は false",
  "補足": "application/ld+json は jsonld-extractor の対象なので含めない"
}
*/
function isJsonMediaType(type) {
  if (typeof type !== "string") return false;
  return type.split(";")[0].trim().toLowerCase() === "application/json";
}

/*
{
  "責務": "JavaScript の値のうち、{ または [ で始まる範囲の終端位置を字句的に求める",
  "処理": [
    "start の文字が { か [ でなければ対象外として null を返す",
    "文字列リテラル（\", ', `）の内側の括弧は数えない。バックスラッシュは次の1文字を読み飛ばす",
    "{ [ で深さを増やし、} ] で減らす。対応しない閉じ括弧は不一致として失敗にする",
    "深さが 0 に戻った位置の次を終端として返す。終わるまでに閉じなければ失敗にする"
  ],
  "引数": {
    "text": "script 本文",
    "start": "値の先頭の位置（0始まり）"
  },
  "戻り値": "null（{ または [ で始まらない）、または { end: 終端の次の位置 } か { reason: 失敗理由 }",
  "補足": "JavaScript を実行せず字句的に数えるだけである。コメントや正規表現リテラル内の括弧は考慮しない。その場合は JSON.parse で失敗として記録される"
}
*/
function findValueEnd(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[") return null;
  // 期待する閉じ括弧を積んでおく
  const expected = [];
  // 文字列リテラルの開始に使われた引用符（文字列の外なら null）
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      // 文字列の中では、エスケープの次の文字を読み飛ばし、同じ引用符で閉じる
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      expected.push("}");
    } else if (ch === "[") {
      expected.push("]");
    } else if (ch === "}" || ch === "]") {
      if (expected.pop() !== ch) return { reason: "括弧が対応していません" };
      if (expected.length === 0) return { end: i + 1 };
    }
  }
  return { reason: "値の終端が見つかりません" };
}

/*
{
  "責務": "1 つの JSON 文字列を JSON.parse で検証し、結果を状態または失敗理由として返す",
  "処理": [
    "前後の空白を除いてから JSON.parse する",
    "成功なら value を、失敗なら reason（例外メッセージ）を返す"
  ],
  "引数": {
    "text": "JSON として解釈する文字列",
    "label": "エラー理由の前に付ける識別名（source_kind など）"
  },
  "戻り値": "{ ok: true, value } または { ok: false, reason }"
}
*/
function parseJsonText(text, label) {
  try {
    return { ok: true, value: JSON.parse(text.trim()) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: label + ": JSON.parse 失敗: " + message };
  }
}

/*
{
  "責務": "script の本文から window 変数への代入を探し、JSON として解釈できる値を取り出す",
  "処理": [
    "WINDOW_ASSIGN_RE の一致ごとに、代入先の変数名を locator にする",
    "代入の右辺が { か [ で始まらなければ、JSON ではないので何も記録せずに次へ進む",
    "findValueEnd で終端を求め、JSON.parse で検証する",
    "成功は states に、失敗は errors に reason 付きで記録する",
    "処理した範囲の後ろから探索を続け、JSON の中身を別の代入として誤認しないようにする"
  ],
  "引数": {
    "body": "script 要素の本文（JavaScript として扱うが実行はしない）",
    "states": "成功した状態を追加する配列（副作用で追加）",
    "errors": "失敗した状態を追加する配列（副作用で追加）"
  },
  "戻り値": "なし（undefined）",
  "副作用": { "states と errors": "引数の配列へ要素を追加する" },
  "補足": "対象は WINDOW_ASSIGN_RE で定めた変数名だけである。未知の変数は無視する"
}
*/
function collectWindowStates(body, states, errors) {
  // 一致の位置を進めるため、呼び出しごとに新しい正規表現を使う
  const re = new RegExp(WINDOW_ASSIGN_RE.source, "g");
  let m;
  while ((m = re.exec(body)) !== null) {
    const name = m[1];
    const valueStart = m.index + m[0].length;
    const found = findValueEnd(body, valueStart);
    // JSON ではない右辺（関数呼び出しなど）は対象外として次へ進む
    if (found === null) continue;
    if (found.reason !== undefined) {
      errors.push({ source_kind: "window_assignment", locator: name, reason: found.reason });
      re.lastIndex = valueStart;
      continue;
    }
    const parsed = parseJsonText(body.slice(valueStart, found.end), "window." + name);
    if (parsed.ok) {
      states.push({ source_kind: "window_assignment", locator: name, value: parsed.value });
    } else {
      errors.push({ source_kind: "window_assignment", locator: name, reason: parsed.reason });
    }
    re.lastIndex = found.end;
  }
}

/*
{
  "責務": "取得済み HTML 文字列から、SPA の埋め込み状態を JSON として取り出す",
  "処理": [
    "html が文字列でなければ INVALID_HTML の失敗を返す",
    "maxBodyBytes が正の安全な整数でなければ既定の 2 MiB を使う",
    "script 要素を文書順に走査し、番号（scriptOrdinal）を振る",
    "取り出し対象（application/json か window 代入を含む script）の本文が上限を超えたら BODY_TOO_LARGE の失敗を返す",
    "type が application/json の script は本文を JSON.parse する。id が __NEXT_DATA__ なら source_kind を next_data にする",
    "それ以外の script は本文から window.__INITIAL_STATE__ と window.__NUXT__ の代入を collectWindowStates で探す",
    "成功は states、失敗は errors へ reason 付きで記録し、全体は失敗にしない"
  ],
  "引数": {
    "html": "取得済みの HTML 文字列",
    "maxBodyBytes": "取り出す本文 1 件のバイト数上限（省略・null・不正値は既定の 2 MiB）"
  },
  "戻り値": "{ ok: true, states, errors } または { ok: false, reason, code }（code は INVALID_HTML か BODY_TOO_LARGE）",
  "エラー": {
    "INVALID_HTML": "html が文字列でない時",
    "BODY_TOO_LARGE": "取り出し対象の本文が上限を超えた時（例外ではなく ok:false で返す）"
  },
  "補足": [
    "states の要素は { source_kind, locator, value }。source_kind は next_data / application_json / window_assignment",
    "locator は script の id、window の変数名。id が無い application/json は script[番号] とする",
    "JavaScript は実行せず、正規表現と字句的な走査だけで切り出す（JSON.parse のみ）",
    "失敗の理由は errors の { source_kind, locator, reason } に入る",
    "上限は取り出し対象の script 本文に対して掛ける。無関係な巨大な JavaScript では失敗しない"
  ]
}
*/
export function extractHydrationStates(html, maxBodyBytes) {
  if (typeof html !== "string") {
    return { ok: false, reason: "html must be a string", code: "INVALID_HTML" };
  }
  // 上限の既定値扱い（null・非数・0 以下・安全でない整数は既定値）
  const max = Number.isSafeInteger(maxBodyBytes) && maxBodyBytes > 0 ? maxBodyBytes : DEFAULT_MAX_BODY_BYTES;
  const states = [];
  const errors = [];
  // 文書順に振る script の番号（0始まり）
  let scriptOrdinal = -1;
  for (const m of html.matchAll(SCRIPT_RE)) {
    scriptOrdinal++;
    const attrs = m[1];
    const body = m[2];
    const type = readAttr(attrs, "type");
    const id = readAttr(attrs, "id");

    // 取り出し対象の script だけ上限を掛ける（無関係な script は対象外）
    const isCandidate = isJsonMediaType(type) || WINDOW_PROBE_RE.test(body);
    if (isCandidate && Buffer.byteLength(body, "utf8") > max) {
      return {
        ok: false,
        reason: "script[" + scriptOrdinal + "] body exceeds maxBodyBytes (" + max + ")",
        code: "BODY_TOO_LARGE"
      };
    }

    if (isJsonMediaType(type)) {
      const isNext = id === NEXT_DATA_ID;
      const sourceKind = isNext ? "next_data" : "application_json";
      // id が無ければ文書内の script 番号で場所を示す
      const locator = id ? id : "script[" + scriptOrdinal + "]";
      const parsed = parseJsonText(body, sourceKind + " " + locator);
      if (parsed.ok) {
        states.push({ source_kind: sourceKind, locator, value: parsed.value });
      } else {
        errors.push({ source_kind: sourceKind, locator, reason: parsed.reason });
      }
      continue;
    }

    collectWindowStates(body, states, errors);
  }
  return { ok: true, states, errors };
}
