/*
{
  "責務": "ユーザー追加のサイト内検索設定を検証し、正規化する",
  "処理": "各設定の id・baseUrl・searchPath・enabled を個別に検査し、id の重複を検出する。違反は index 付きで集めて返す",
  "引数": "entries: 設定オブジェクトの配列 { id, baseUrl, searchPath, enabled? }",
  "戻り値": "成功 { ok: true, configs: 正規化済み配列 } / 失敗 { ok: false, errors: [{ index, reason }] }"
}
*/
export function normalizeSiteConfigs(entries) {
  // 入力が配列でない場合は全体のエラーとして index -1 を返す
  if (!Array.isArray(entries)) {
    return { ok: false, errors: [{ index: -1, reason: "entries_not_array" }] };
  }
  const errors = [];
  const configs = [];
  const seenIds = new Set();
  entries.forEach((entry, index) => {
    // 1件ずつ検査し、違反があれば errors に積んで次の項目へ進む
    const result = normalizeOne(entry);
    if (result.error) {
      errors.push({ index, reason: result.error });
      return;
    }
    const config = result.config;
    if (seenIds.has(config.id)) {
      errors.push({ index, reason: "duplicate_id" });
      return;
    }
    seenIds.add(config.id);
    configs.push(config);
  });
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, configs };
}

/*
{
  "責務": "検索URLを組み立てる",
  "処理": "searchPath の {q} を encodeURIComponent 済みのクエリで置換し、baseUrl を基点に絶対URLへ解決する",
  "引数": "config: 正規化済みの設定 { baseUrl, searchPath }、query: 検索語の文字列",
  "戻り値": "検索先の絶対URL文字列。query が文字列でない場合は TypeError を投げる"
}
*/
export function buildSearchUrl(config, query) {
  // 検索語は文字列のみ受け付ける
  if (typeof query !== "string") {
    throw new TypeError("query must be a string");
  }
  const encoded = encodeURIComponent(query);
  const path = config.searchPath.split("{q}").join(encoded);
  return new URL(path, config.baseUrl).href;
}

/*
{
  "責務": "1件の設定を検査し、正規化した値を作る（内部関数）",
  "処理": "各フィールドの型と形式を確認し、enabled の既定値 true を補う",
  "引数": "entry: 検査対象の値（任意の型）",
  "戻り値": "成功 { config } / 失敗 { error: 理由コード }"
}
*/
function normalizeOne(entry) {
  // オブジェクトでなければ検査できない
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    return { error: "entry_not_object" };
  }
  const { id, baseUrl, searchPath } = entry;
  // id は英数字とハイフンのみ
  if (typeof id !== "string" || !/^[A-Za-z0-9-]+$/.test(id)) {
    return { error: "invalid_id" };
  }
  // baseUrl は http または https の絶対URLのみ
  if (typeof baseUrl !== "string" || !isHttpUrl(baseUrl)) {
    return { error: "invalid_base_url" };
  }
  // searchPath は相対パスで、{q} を必ず含む
  if (typeof searchPath !== "string" || isAbsoluteLike(searchPath)) {
    return { error: "invalid_search_path" };
  }
  if (!searchPath.includes("{q}")) {
    return { error: "missing_query_placeholder" };
  }
  // enabled は省略時 true、指定時は真偽値のみ
  const enabled = entry.enabled === undefined ? true : entry.enabled;
  if (typeof enabled !== "boolean") {
    return { error: "invalid_enabled" };
  }
  return { config: { id, baseUrl, searchPath, enabled } };
}

/*
{
  "責務": "文字列が http または https の絶対URLかを判定する（内部関数）",
  "処理": "URL として解析し、protocol が http: か https: であるかを確認する",
  "引数": "value: 判定する文字列",
  "戻り値": "真なら true、解析失敗や他プロトコルなら false"
}
*/
function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/*
{
  "責務": "searchPath が絶対URLやプロトコル相対になっていないかを判定する（内部関数）",
  "処理": "先頭が「スキーム:」または「//」の形かを正規表現で確認する",
  "引数": "value: 判定する文字列",
  "戻り値": "絶対URL風なら true、相対パスなら false"
}
*/
function isAbsoluteLike(value) {
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value) || value.startsWith("//");
}
