/*
{
  "責務": "画像候補（URL・寸法・MIME・由来・派生フラグ）に role（original / preview / icon / unknown）を付け、MIME と URL 拡張子の食い違いを警告する。画像データの取得・デコードは行わない",
  "処理": "候補を入力順に走査し、寸法の妥当性、アイコン寸法、プレビュー条件、MIME と拡張子の整合を判定する。候補の他のフィールドはそのまま残す",
  "引数": "candidates: { url, width, height, mime, source_kind, is_derivative } の配列",
  "戻り値": "{ classified: 各候補に role と warnings を付けた配列（入力順）。role は original / preview / icon / unknown、warnings は文字列の配列（mime_extension_mismatch のみ）}"
}
*/

// アイコンとみなす最大の辺（px）。いずれかの辺がこの値以下ならアイコン。
const ICON_MAX_SIDE = 32;
// プレビューとみなす最長辺（px）の上限。これ未満ならサイズが小さいとみなす（仮の既定値）。
const PREVIEW_MAX_SIDE = 400;

// 拡張子から期待される正規の MIME への対応表
const EXTENSION_MIME = Object.freeze({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  bmp: "image/bmp"
});

/*
{
  "責務": "寸法の値が正の整数かを判定する",
  "処理": "Number.isInteger で整数を確かめ、0 より大きいかを見る",
  "引数": "value: 判定する値（任意の型）",
  "戻り値": "正の整数なら true、それ以外（小数・負数・0・文字列・NaN など）は false"
}
*/
function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

/*
{
  "責務": "URL のパス部分から拡張子を取り出す",
  "処理": "URL として解析し、pathname の最後の拡張子を小文字で返す。解析できない場合は文字列の末尾から判定する",
  "引数": "url: 候補の URL 文字列",
  "戻り値": "小文字の拡張子（ドットなし）。無ければ null"
}
*/
function extensionOf(url) {
  if (typeof url !== "string") return null;
  let path = url;
  try {
    // 絶対 URL なら pathname だけを使い、クエリや fragment を除く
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
  "責務": "候補の MIME と URL 拡張子が食い違うかを判定する",
  "処理": "拡張子が対応表にあり、MIME が文字列として与えられている時だけ比較する。MIME のパラメータ（; charset など）は除き、小文字で比べる",
  "引数": "candidate: 画像候補のオブジェクト",
  "戻り値": "食い違いがあれば true。判定できない（拡張子や MIME が無い、表に無い）場合は false"
}
*/
function hasMimeExtensionMismatch(candidate) {
  const ext = extensionOf(candidate.url);
  // 対応表に無い拡張子は判定しない
  if (ext === null || !Object.prototype.hasOwnProperty.call(EXTENSION_MIME, ext)) return false;
  // MIME が無い場合は食い違いとは扱わない
  if (typeof candidate.mime !== "string" || candidate.mime.trim() === "") return false;
  const mime = candidate.mime.split(";")[0].trim().toLowerCase();
  return mime !== EXTENSION_MIME[ext];
}

/*
{
  "責務": "1 件の候補に role を決める",
  "処理": [
    "width と height が正の整数でなければ unknown にする",
    "いずれかの辺が 32px 以下なら icon にする",
    "is_derivative が真、または最長辺が PREVIEW_MAX_SIDE 未満なら preview にする",
    "それ以外は original にする"
  ],
  "引数": "candidate: 寸法が検査済みでない可能性のある画像候補",
  "戻り値": "role の文字列（original / preview / icon / unknown）"
}
*/
function decideRole(candidate) {
  if (!isPositiveInteger(candidate.width) || !isPositiveInteger(candidate.height)) {
    return "unknown";
  }
  // 小さい辺がアイコン寸法以下ならアイコン（プレビューより優先）
  if (Math.min(candidate.width, candidate.height) <= ICON_MAX_SIDE) return "icon";
  // 派生フラグが真（厳密に true）か、サイズが小さければプレビュー
  if (candidate.is_derivative === true) return "preview";
  if (Math.max(candidate.width, candidate.height) < PREVIEW_MAX_SIDE) return "preview";
  return "original";
}

/*
{
  "責務": "画像候補の配列に role と警告を付けて返す",
  "処理": [
    "candidates が配列であることを確かめる",
    "各要素がオブジェクトであることを確かめる",
    "decideRole で role を決める",
    "MIME と拡張子の食い違いがあれば warnings に mime_extension_mismatch を入れる",
    "元の候補の全フィールドを残して入力順に並べる"
  ],
  "引数": "candidates: { url, width, height, mime, source_kind, is_derivative } の配列",
  "戻り値": "{ classified: [{ ...候補, role, warnings }] }。件数は入力と一致する",
  "エラー": "candidates が配列でない、または要素がオブジェクトでない場合は TypeError（呼び出し側の誤用として扱う）",
  "補足": [ "寸法不明の候補も除外せず unknown として返す", "画像データは取得・デコードしない" ]
}
*/
export function classifyImages(candidates) {
  if (!Array.isArray(candidates)) {
    throw new TypeError("candidates は配列である必要があります");
  }
  const classified = candidates.map((candidate) => {
    if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new TypeError("candidates の各要素はオブジェクトである必要があります");
    }
    const warnings = [];
    if (hasMimeExtensionMismatch(candidate)) warnings.push("mime_extension_mismatch");
    return { ...candidate, role: decideRole(candidate), warnings };
  });
  return { classified };
}
