// Internet Archive の CDX 応答（JSON 配列）を解析する純粋関数。
// HTTP 通信もファイル操作も行わず、例外は投げずに戻り値で結果を返す。

// 必須列（timestamp の検査と record の基本項目に使う）
const REQUIRED_COLUMNS = ["urlkey", "timestamp", "original", "mimetype", "digest"];
// timestamp の形式（YYYYMMDDhhmmss の 14 桁の数字）
const FULL_TIMESTAMP_PATTERN = /^\d{14}$/;
// 数字だけの文字列を判定する正規表現（statuscode と length に使う）
const DIGITS_PATTERN = /^\d+$/;

/*
{
  "責務": { "toNumberOrNull": "数字で表せる値を数値に変換し、それ以外は null にする" },
  "処理": [
    "数値なら非負の整数かを確かめる",
    "文字列なら数字だけの形式かを確かめてから Number に変換する",
    "どちらにも当てはまらなければ null を返す"
  ],
  "引数": { "value": "CDX の 1 セルの値（任意の型）" },
  "戻り値": { "number|null": "数値に変換できれば数値、できなければ null" },
  "補足": [ "空文字や負数、小数は null とする" ]
}
*/
function toNumberOrNull(value) {
  // 数値型の場合は非負の整数だけを許可する
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  // 文字列の場合は数字だけの形式を確かめてから変換する
  if (typeof value === "string" && DIGITS_PATTERN.test(value)) {
    return Number(value);
  }
  return null;
}

/*
{
  "責務": { "buildRecord": "1 行の配列を列名に対応付けた record に変換する" },
  "処理": [
    "列名と同じ位置の値を取り出す",
    "timestamp が 14 桁の数字かを確かめる",
    "statuscode と length は数値または null にそろえる"
  ],
  "引数": {
    "columns": "列名の配列（先頭行）",
    "row": "1 行分の値の配列（列数は columns と一致済みを前提とする）"
  },
  "戻り値": {
    "record|null": "正しければ record オブジェクト、timestamp 不正などの場合は null"
  },
  "補足": [ "必須列が列名に無い場合も null を返す" ]
}
*/
function buildRecord(columns, row) {
  // 列名から値を引けるように対応表を作る
  const cells = {};
  for (let i = 0; i < columns.length; i += 1) {
    cells[columns[i]] = row[i];
  }
  // 必須列が揃っていなければ、この行は検査できないので不正とする
  for (const column of REQUIRED_COLUMNS) {
    if (!(column in cells)) {
      return null;
    }
  }
  // timestamp は 14 桁の数字であることを必須とする
  const timestamp = cells.timestamp;
  if (typeof timestamp !== "string" || !FULL_TIMESTAMP_PATTERN.test(timestamp)) {
    return null;
  }
  return {
    urlkey: cells.urlkey,
    timestamp,
    original: cells.original,
    mimetype: cells.mimetype,
    statuscode: toNumberOrNull(cells.statuscode),
    digest: cells.digest,
    length: toNumberOrNull(cells.length),
  };
}

/*
{
  "責務": { "parseCdxResponse": "CDX の JSON 配列応答を検査し、record の配列に変換する" },
  "処理": [
    "body が文字列かを確かめる",
    "JSON.parse を try/catch で包んで解析する",
    "配列で、先頭行が列名の配列かを確かめる",
    "行が無ければ empty とする",
    "各行の列数と timestamp を検査し、1 行でも不正なら全体を malformed_row とする"
  ],
  "引数": { "input": "{ body: string（CDX の JSON 配列応答）}" },
  "戻り値": {
    "ok:true": "{ ok: true, records: [ { urlkey, timestamp, original, mimetype, statuscode, digest, length } ] }",
    "ok:false": "{ ok: false, reason: \"invalid_input\" | \"empty\" | \"malformed_row\" }"
  },
  "エラー": {
    "invalid_input": "入力が無い、body が文字列でない、JSON として解析できない、配列でない",
    "empty": "配列が空、または列名の行だけで行が無い",
    "malformed_row": "行の列数が列名と合わない、timestamp が 14 桁の数字でない、必須列が無い"
  },
  "補足": [ "例外は投げない", "外部ライブラリは使わない", "HTTP は行わない" ]
}
*/
export function parseCdxResponse(input) {
  // 入力がオブジェクトでない場合は不正入力として扱う
  if (input === null || typeof input !== "object" || typeof input.body !== "string") {
    return { ok: false, reason: "invalid_input" };
  }

  // JSON として解析する（失敗時は不正入力）
  let parsed;
  try {
    parsed = JSON.parse(input.body);
  } catch (error) {
    return { ok: false, reason: "invalid_input" };
  }

  // 解析結果は配列でなければならない
  if (!Array.isArray(parsed)) {
    return { ok: false, reason: "invalid_input" };
  }

  // 空配列、または列名の行だけの場合は empty とする
  if (parsed.length === 0) {
    return { ok: false, reason: "empty" };
  }
  const columns = parsed[0];
  if (!Array.isArray(columns) || columns.some((name) => typeof name !== "string")) {
    return { ok: false, reason: "invalid_input" };
  }
  if (parsed.length === 1) {
    return { ok: false, reason: "empty" };
  }

  // 各行を検査する。1 行でも不正なら全体を malformed_row とし、行を落とさない
  const records = [];
  for (let i = 1; i < parsed.length; i += 1) {
    const row = parsed[i];
    if (!Array.isArray(row) || row.length !== columns.length) {
      return { ok: false, reason: "malformed_row" };
    }
    const record = buildRecord(columns, row);
    if (record === null) {
      return { ok: false, reason: "malformed_row" };
    }
    records.push(record);
  }

  return { ok: true, records };
}
