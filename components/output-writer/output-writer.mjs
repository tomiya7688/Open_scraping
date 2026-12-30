/*
{
  "責務": "抽出レコードを TXT・Markdown・CSV・JSONL の文字列に変換する純粋関数（ZIP・ファイル書込は対象外）",
  "処理": "形式名から変換器を選び、レコード配列を検証してから文字列を生成する。出典(source)は全形式で欠落させない",
  "引数": "format: 'txt' | 'markdown' | 'md' | 'csv' | 'jsonl'、records: [{ value, source }] の配列（sourceは出典URLを含む文字列またはオブジェクト）",
  "戻り値": "成功時 { ok: true, text: 生成文字列 }、失敗時 { ok: false, reason: 'unsupported_format' | 'invalid_records' | 'invalid_record', index? }。例外は投げない"
}
*/
export function renderOutput(format, records) {
  // 形式名から変換器を引く。Mapを使い、__proto__ などの名前で誤って一致しないようにする
  const renderer = typeof format === "string" ? RENDERERS.get(format) : undefined;
  if (renderer === undefined) return { ok: false, reason: "unsupported_format" };
  if (!Array.isArray(records)) return { ok: false, reason: "invalid_records" };
  // 来歴を欠落させないため、出典の無いレコードは拒否する
  for (let index = 0; index < records.length; index++) {
    const rec = records[index];
    if (rec === null || typeof rec !== "object" || isMissingSource(rec.source)) {
      return { ok: false, reason: "invalid_record", index };
    }
  }
  return { ok: true, text: renderer(records) };
}

// 形式名から変換器への対応。別名 md は markdown と同じ変換器を使う
const RENDERERS = new Map([
  ["txt", renderTxt],
  ["markdown", renderMarkdown],
  ["md", renderMarkdown],
  ["csv", renderCsv],
  ["jsonl", renderJsonl]
]);

/*
{
  "責務": "出典が欠落しているかの判定",
  "処理": "undefined・null・空文字を欠落とみなす",
  "引数": "source: レコードの出典",
  "戻り値": "欠落していれば true"
}
*/
function isMissingSource(source) {
  return source === undefined || source === null || source === "";
}

/*
{
  "責務": "任意の値を文字列へ変換する",
  "処理": "文字列はそのまま返す。それ以外は JSON 文字列化し、変換できない場合は String() を使う。undefined は空文字",
  "引数": "v: 任意の値",
  "戻り値": "文字列"
}
*/
function valueText(v) {
  if (typeof v === "string") return v;
  try {
    const json = JSON.stringify(v);
    return json === undefined ? "" : json;
  } catch {
    // BigInt や循環参照は JSON 化できないため文字列化へ逃がす
    return String(v);
  }
}

/*
{
  "責務": "見出し行用に出典を1行の文字列にする",
  "処理": "valueText で文字列化し、改行を空白へ置き換えて見出しが複数行に割れないようにする",
  "引数": "source: レコードの出典",
  "戻り値": "1行の文字列"
}
*/
function headingText(source) {
  return valueText(source).replace(/[\r\n]+/g, " ");
}

/*
{
  "責務": "JSON に入れられる値へ変換する",
  "処理": "JSON 化して再解析した値を返す。JSON 化できない場合は valueText の文字列を使う",
  "引数": "v: 任意の値",
  "戻り値": "JSON に直接入れられる値"
}
*/
function jsonValue(v) {
  try {
    const json = JSON.stringify(v);
    return json === undefined ? null : JSON.parse(json);
  } catch {
    return valueText(v);
  }
}

/*
{
  "責務": "TXT 形式の文字列を生成する",
  "処理": "各レコードを「出典: URL」の行、値の行、空行の順に並べる",
  "引数": "records: 検証済みのレコード配列",
  "戻り値": "TXT 文字列（レコードが無ければ空文字）"
}
*/
function renderTxt(records) {
  return records
    .map((rec) => `出典: ${headingText(rec.source)}\n${valueText(rec.value)}\n\n`)
    .join("");
}

/*
{
  "責務": "Markdown 形式の文字列を生成する",
  "処理": "各レコードを「## 出典: URL」の見出し、空行、値、空行の順に並べる",
  "引数": "records: 検証済みのレコード配列",
  "戻り値": "Markdown 文字列（レコードが無ければ空文字）"
}
*/
function renderMarkdown(records) {
  return records
    .map((rec) => `## 出典: ${headingText(rec.source)}\n\n${valueText(rec.value)}\n\n`)
    .join("");
}

/*
{
  "責務": "CSV 1フィールドを RFC 4180 に従ってエスケープする",
  "処理": "カンマ・ダブルクォート・CR・LF を含む場合は全体をダブルクォートで囲み、内部のダブルクォートを二重にする",
  "引数": "field: 文字列のフィールド",
  "戻り値": "エスケープ済みのフィールド文字列"
}
*/
function csvField(field) {
  return /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

/*
{
  "責務": "CSV 形式の文字列を生成する",
  "処理": "ヘッダー行 value,source の後に各レコードを並べ、レコード区切りは CRLF とする（RFC 4180）",
  "引数": "records: 検証済みのレコード配列",
  "戻り値": "CSV 文字列（レコードが無ければヘッダー行のみ）"
}
*/
function renderCsv(records) {
  const rows = [["value", "source"]];
  for (const rec of records) {
    rows.push([valueText(rec.value), valueText(rec.source)]);
  }
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/*
{
  "責務": "JSONL 形式の文字列を生成する",
  "処理": "各レコードを {value, source} の1行JSONにし、末尾に改行を付ける。JSON 文字列内の改行はエスケープされるため1行に収まる",
  "引数": "records: 検証済みのレコード配列",
  "戻り値": "JSONL 文字列（レコードが無ければ空文字）"
}
*/
function renderJsonl(records) {
  return records
    .map((rec) => JSON.stringify({ value: jsonValue(rec.value), source: jsonValue(rec.source) }) + "\n")
    .join("");
}
