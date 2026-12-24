/*
{
  "責務": "サイト内検索の設定から検索URLを組み立てる純粋関数を提供する",
  "処理": "baseUrl の scheme と認証情報、queryParam と pageParam の形式、page、query、extraParams を検査し、問題が無ければ URL と URLSearchParams で既存クエリを保持したまま検索URLを作る。例外は投げず、不正な入力は戻り値で返す",
  "補足": "外部ライブラリは使わず Node 標準の URL と URLSearchParams のみを使う。入力オブジェクトは変更しない"
}
*/

// 許可するパラメータ名の形式（英数字と _ - のみ）
const PARAM_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

// 許可する URL の scheme
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

/*
{
  "責務": "パラメータ名が許可された形式かを判定する",
  "処理": "文字列であり、英数字と _ - のみで構成されるかを正規表現で確かめる",
  "引数": "name: 検査するパラメータ名（任意の値）",
  "戻り値": "許可された形式なら true、それ以外は false"
}
*/
function isValidParamName(name) {
  return typeof name === "string" && PARAM_NAME_PATTERN.test(name);
}

/*
{
  "責務": "サイト内検索の検索URLを組み立てる",
  "処理": "1 baseUrl を URL として解析し scheme（http/https のみ）と認証情報の有無を検査する。2 queryParam と pageParam（既定 page）の形式を検査する。3 page は 1 以上の整数であることを検査し、2 以上の時のみ pageParam を追加する。4 query は前後の空白を除き、空なら empty_query とする。5 extraParams の値は文字列であることを検査し、name が queryParam または pageParam と同じなら reserved_param とする。6 検査を通った場合、baseUrl の既存クエリを残したまま queryParam、extraParams、pageParam の順に URLSearchParams で追加する",
  "引数": "input: { baseUrl: string（http/https のみ）, queryParam: string（英数字と _ - のみ）, query: string, extraParams?: {name: value}（値は文字列）, page?: number（1 以上の整数）, pageParam?: string（既定 \"page\"） }",
  "戻り値": "成功時 { ok: true, url: string }。失敗時 { ok: false, reason } で、reason は invalid_input | unsafe_scheme | empty_query | reserved_param のいずれか",
  "エラー": "例外は投げない。scheme が http/https 以外なら unsafe_scheme、認証情報を含む・URLとして解析できない・形式が不正なら invalid_input、query が空なら empty_query、予約名との衝突なら reserved_param を返す",
  "補足": "値のエンコードは URLSearchParams に任せる。検査の順序は baseUrl、queryParam、pageParam、page、query、extraParams の順とする"
}
*/
export function buildSiteSearchUrl(input) {
  const fail = (reason) => ({ ok: false, reason });

  // 入力がオブジェクトでなければ不正とする
  if (input === null || typeof input !== "object") {
    return fail("invalid_input");
  }
  const { baseUrl, queryParam, query, extraParams, page, pageParam = "page" } = input;

  // baseUrl の検査（文字列であること、解析できること、scheme が http/https であること）
  if (typeof baseUrl !== "string") {
    return fail("invalid_input");
  }
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return fail("invalid_input");
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    return fail("unsafe_scheme");
  }
  // 認証情報（user:pass@）を含む baseUrl は拒否する
  if (url.username !== "" || url.password !== "") {
    return fail("invalid_input");
  }

  // パラメータ名の形式検査
  if (!isValidParamName(queryParam) || !isValidParamName(pageParam)) {
    return fail("invalid_input");
  }

  // page は未指定、または 1 以上の整数のみ許可する
  if (page !== undefined && (!Number.isInteger(page) || page < 1)) {
    return fail("invalid_input");
  }

  // query は前後の空白を除いて判定する
  if (typeof query !== "string") {
    return fail("invalid_input");
  }
  const trimmedQuery = query.trim();
  if (trimmedQuery === "") {
    return fail("empty_query");
  }

  // extraParams の検査（オブジェクトであること、値が文字列であること、予約名を使わないこと）
  const extras = extraParams === undefined ? {} : extraParams;
  if (extras === null || typeof extras !== "object" || Array.isArray(extras)) {
    return fail("invalid_input");
  }
  for (const [name, value] of Object.entries(extras)) {
    if (typeof value !== "string") {
      return fail("invalid_input");
    }
    if (name === queryParam || name === pageParam) {
      return fail("reserved_param");
    }
  }

  // 既存クエリを残したまま、queryParam、extraParams、page の順に追加する
  const params = url.searchParams;
  params.append(queryParam, trimmedQuery);
  for (const [name, value] of Object.entries(extras)) {
    params.append(name, value);
  }
  if (page !== undefined && page >= 2) {
    params.append(pageParam, String(page));
  }

  return { ok: true, url: url.toString() };
}
