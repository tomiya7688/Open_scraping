/*
{
  "責務": "統計・数表のセル文字列を、元の文字列・単位・欠損・出典を保持したまま数値へ正規化する",
  "処理": "全角数字・全角記号を半角へ寄せて解析用の文字列を作り、欠損表記を判定し、桁区切り・小数・末尾の単位を読む。換算や推測はせず、解釈できない表記は ambiguous にする。元の raw は書き換えない",
  "引数": "なし（この注釈はモジュール全体の説明）",
  "戻り値": "なし（この注釈はモジュール全体の説明）",
  "補足": "外部ライブラリを使わない。単位は文字列として保持し、万・億などの位取り語を伴う単位は値の意味が変わるため ambiguous とする"
}
*/

// 欠損として扱うセル表記（前後の空白を除いて完全一致）
const MISSING_TOKENS = new Set(["", "-", "—", "ー", "N/A", "n/a", "なし"]);

// 符号・桁区切りカンマ付きの整数部・任意の小数部からなる数値表記
const NUMBER_RE = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

// 単位として許可する文字（数字・空白・記号を含まない文字列と % 記号）
const UNIT_RE = /^(?:[%％]|[\p{L}\p{M}]+)$/u;

// 位取り語で始まる単位（値の意味が変わるため換算せず曖昧扱いにする）
const SCALE_UNIT_RE = /^[十百千万億兆]/;

// 全角の数字・記号を半角へ寄せる対応表（解析用の文字列にのみ使う）
const FULLWIDTH_MAP = {
  "，": ",",
  "．": ".",
  "－": "-",
  "−": "-",
  "＋": "+"
};

/*
{
  "責務": "セル文字列の全角数字と全角記号を半角へ寄せる",
  "処理": "全角数字（０〜９）を半角数字へ変換し、FULLWIDTH_MAP にある記号を半角へ置き換える。％などの単位記号はそのまま残す",
  "引数": "s: 前後の空白を除いた文字列",
  "戻り値": "string: 解析用に正規化した文字列"
}
*/
function toHalfwidth(s) {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，．－−＋]/g, (c) => FULLWIDTH_MAP[c]);
}

/*
{
  "責務": "文字列セルを数値・単位・欠損・出典付きの結果オブジェクトへ変換する",
  "処理": "raw を変更せず保持し、文字列でなければ not_string とする。欠損表記なら missing:true で value:null を返す。それ以外は解析用文字列から数値部と末尾の単位を分け、数値部が桁区切りの正しい表記で単位が文字列として妥当な場合のみ値を返す。解釈できない場合は ambiguous とし値を作らない",
  "引数": "raw: セルの値（文字列を想定）, options: { source?: 出典 }（省略可）",
  "戻り値": "{ ok: boolean, value: number|null, unit: string|null, raw: 元の値, missing: boolean, reason?: 'not_string'|'ambiguous', source?: 出典 }"
}
*/
export function normalizeCell(raw, options = {}) {
  const opts = options !== null && typeof options === "object" ? options : {};
  // 出典は指定があった場合のみ結果に含める
  const withSource = (result) =>
    Object.prototype.hasOwnProperty.call(opts, "source") && opts.source !== undefined
      ? { ...result, source: opts.source }
      : result;

  if (typeof raw !== "string") {
    return withSource({ ok: false, value: null, unit: null, raw, missing: false, reason: "not_string" });
  }

  const trimmed = raw.trim();
  if (MISSING_TOKENS.has(trimmed)) {
    return withSource({ ok: true, value: null, unit: null, raw, missing: true });
  }

  // 解析用に全角を半角へ寄せる。raw は元のまま残す
  const normalized = toHalfwidth(trimmed);

  // 先頭が数値部、残りが単位（空白は区切りとして許す）
  const m = /^([+-]?\d[\d,]*(?:\.\d+)?)(?:\s*(.*))?$/.exec(normalized);
  if (!m) {
    return withSource({ ok: false, value: null, unit: null, raw, missing: false, reason: "ambiguous" });
  }
  const numberPart = m[1];
  const unitPart = (m[2] ?? "").trim();

  if (!NUMBER_RE.test(numberPart)) {
    return withSource({ ok: false, value: null, unit: null, raw, missing: false, reason: "ambiguous" });
  }
  if (unitPart !== "" && (!UNIT_RE.test(unitPart) || SCALE_UNIT_RE.test(unitPart))) {
    return withSource({ ok: false, value: null, unit: null, raw, missing: false, reason: "ambiguous" });
  }

  const value = Number(numberPart.replace(/,/g, ""));
  if (!Number.isFinite(value)) {
    return withSource({ ok: false, value: null, unit: null, raw, missing: false, reason: "ambiguous" });
  }

  return withSource({
    ok: true,
    value,
    unit: unitPart === "" ? null : unitPart,
    raw,
    missing: false
  });
}
