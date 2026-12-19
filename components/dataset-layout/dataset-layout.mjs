/*
{
  "責務": "データセットの名前と版から、保存ファイルの配置計画（ファイル名と内容種別と内容文字列）を作る純粋関数を提供する",
  "処理": "名前と版を検証し、本体(JSONL)・出典・版情報・スナップショット参照の4ファイルの内容を文字列として組み立てる。ファイルへの書込みは行わない",
  "引数": "planDatasetLayout({ name: 英数字・ハイフン・アンダースコアのみの文字列, version: 正の整数, records: 配列, sourceUrls: 文字列の配列, snapshotAt: 文字列またはnull })",
  "戻り値": "成功時 { ok: true, name, version, files: [{ file, kind, content }] }。失敗時 { ok: false, reason }（reason は invalid_name / invalid_version / invalid_records / invalid_source_urls / invalid_snapshot_at のいずれか）",
  "補足": "file は保存先ディレクトリからの相対ファイル名。kind は body / sources / version / snapshot のいずれか"
}
*/

// 名前として許可する文字（英数字・ハイフン・アンダースコア）。パス区切りや . は含まれないため .. も拒否される
const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

// 保存ファイルの配置定義。順序は計画の出力順と一致させる
const FILE_LAYOUT = Object.freeze([
  { file: "data.jsonl", kind: "body" },
  { file: "sources.json", kind: "sources" },
  { file: "version.json", kind: "version" },
  { file: "snapshot.json", kind: "snapshot" }
]);

/*
{
  "責務": "名前が許可文字だけで構成されているかを判定する",
  "処理": "文字列型であり、NAME_PATTERN に一致するかを確認する",
  "引数": "name: 任意の値",
  "戻り値": "許可されていれば true、それ以外は false"
}
*/
function isValidName(name) {
  return typeof name === "string" && NAME_PATTERN.test(name);
}

/*
{
  "責務": "版が正の整数かを判定する",
  "処理": "Number.isInteger で整数を確認し、1以上かを確認する",
  "引数": "version: 任意の値",
  "戻り値": "正の整数なら true、それ以外は false"
}
*/
function isValidVersion(version) {
  return Number.isInteger(version) && version >= 1;
}

/*
{
  "責務": "本体レコードをJSONL文字列に変換する",
  "処理": "各レコードを1行のJSONにし、改行で連結する。空配列の場合は空文字列を返す",
  "引数": "records: 配列（検証済み）",
  "戻り値": "JSONL文字列（各行末に改行を付与）"
}
*/
function toJsonl(records) {
  return records.map((record) => `${JSON.stringify(record)}\n`).join("");
}

/*
{
  "責務": "データセットの保存ファイル配置計画を作る",
  "処理": "名前・版・レコード・出典URL・スナップショット日時を順に検証し、不正があれば理由付きで返す。正常な場合は4ファイル分の内容文字列を組み立てる。ファイルへの書込みは行わない",
  "引数": "{ name, version, records, sourceUrls, snapshotAt }。records は配列、sourceUrls は文字列の配列（省略時は空配列）、snapshotAt は文字列または null",
  "戻り値": "成功時 { ok: true, name, version, files: [{ file, kind, content }] }。失敗時 { ok: false, reason }"
}
*/
export function planDatasetLayout({ name, version, records = [], sourceUrls = [], snapshotAt = null } = {}) {
  if (!isValidName(name)) {
    return { ok: false, reason: "invalid_name" };
  }
  if (!isValidVersion(version)) {
    return { ok: false, reason: "invalid_version" };
  }
  if (!Array.isArray(records)) {
    return { ok: false, reason: "invalid_records" };
  }
  if (!Array.isArray(sourceUrls) || !sourceUrls.every((url) => typeof url === "string")) {
    return { ok: false, reason: "invalid_source_urls" };
  }
  if (snapshotAt !== null && typeof snapshotAt !== "string") {
    return { ok: false, reason: "invalid_snapshot_at" };
  }

  // 各ファイルの内容を種別ごとに組み立てる
  const contents = {
    body: toJsonl(records),
    sources: `${JSON.stringify({ sources: sourceUrls }, null, 2)}\n`,
    version: `${JSON.stringify({ name, version }, null, 2)}\n`,
    snapshot: `${JSON.stringify({ snapshot_at: snapshotAt }, null, 2)}\n`
  };

  const files = FILE_LAYOUT.map(({ file, kind }) => ({ file, kind, content: contents[kind] }));
  return { ok: true, name, version, files };
}
