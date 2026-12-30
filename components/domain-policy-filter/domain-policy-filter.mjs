/*
{
  "責務": "URL候補配列を、許可ドメイン(allow)と除外ドメイン(deny)で判定し、通過と除外に分ける",
  "処理": "各候補からURLを解析してhostnameを得る。解析失敗やhttp/https以外は invalid_url。denyのいずれかに一致すれば denied（deny優先）。allowが空でなければ、いずれにも一致しなければ not_allowed。一致判定はサブドメインを親ドメインに含める。入力順を保つ",
  "引数": "items: string（URL）または { url: string } の配列。policy: { allow?: string[], deny?: string[] }（省略時は空配列扱い）",
  "戻り値": "{ kept: 通過した元の項目の配列, rejected: [{ item: 元の項目, reason: 'invalid_url' | 'denied' | 'not_allowed' }] }"
}
*/
export function filterByDomainPolicy(items, policy = {}) {
  // 入力は配列である必要がある
  if (!Array.isArray(items)) {
    throw new TypeError("items は配列である必要があります");
  }
  if (policy === null || typeof policy !== "object") {
    throw new TypeError("policy はオブジェクトである必要があります");
  }
  // 許可・除外ドメインを正規化する（小文字化、末尾のドットと先頭の "*." を除去）
  const allow = normalizeDomains(policy.allow, "allow");
  const deny = normalizeDomains(policy.deny, "deny");

  const result = { kept: [], rejected: [] };
  for (const item of items) {
    // URLを取り出して解析する
    const host = extractHost(item);
    if (host === null) {
      result.rejected.push({ item, reason: "invalid_url" });
      continue;
    }
    // deny を優先して判定する
    if (deny.some((d) => matchesDomain(host, d))) {
      result.rejected.push({ item, reason: "denied" });
      continue;
    }
    // allow が空でなければ、いずれかに一致する必要がある
    if (allow.length > 0 && !allow.some((a) => matchesDomain(host, a))) {
      result.rejected.push({ item, reason: "not_allowed" });
      continue;
    }
    result.kept.push(item);
  }
  return result;
}

/*
{
  "責務": "ドメイン指定の配列を比較しやすい形に正規化する",
  "処理": "未指定はそのまま空配列。配列でない、または文字列以外の要素があれば例外。各要素を小文字化し、末尾のドットと先頭の '*.' を除去する。空文字は除外する",
  "引数": "value: 文字列の配列（省略可）。name: エラー表示用の指定名（'allow' または 'deny'）",
  "戻り値": "正規化済みドメインの配列"
}
*/
function normalizeDomains(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new TypeError(`${name} は文字列の配列である必要があります`);
  }
  const domains = [];
  for (const v of value) {
    if (typeof v !== "string") {
      throw new TypeError(`${name} の要素は文字列である必要があります`);
    }
    const d = v.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
    if (d === "") continue;
    // URLと同じ表記（IDNのpunycode等）に揃える。解析できない値は入力のまま使う
    let host = d;
    try {
      host = new URL(`http://${d}`).hostname.replace(/\.$/, "");
    } catch {
      // 解析できない場合は正規化前の値を使う
    }
    domains.push(host);
  }
  return domains;
}

/*
{
  "責務": "候補項目からURLのhostnameを取り出す",
  "処理": "項目が文字列ならそれをURLとみなし、オブジェクトなら url プロパティを使う。URLとして解析し、http または https で hostname が空でないものだけ返す。解析に失敗した場合は null を返す",
  "引数": "item: 候補項目（文字列または { url } オブジェクト）",
  "戻り値": "小文字のhostname。取り出せない場合は null"
}
*/
function extractHost(item) {
  const raw = typeof item === "string" ? item : item !== null && typeof item === "object" ? item.url : undefined;
  if (typeof raw !== "string") return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // URL.hostname は小文字化済み。末尾のドットは除去する
  const host = url.hostname.replace(/\.$/, "");
  return host === "" ? null : host;
}

/*
{
  "責務": "hostnameが指定ドメインと一致、またはそのサブドメインであるかを判定する",
  "処理": "hostが domain と等しい、または '.' + domain で終わる場合に true を返す。部分文字列の一致（example.com に対する badexample.com）は一致とみなさない",
  "引数": "host: 小文字のhostname。domain: 正規化済みのドメイン",
  "戻り値": "一致すれば true、しなければ false"
}
*/
function matchesDomain(host, domain) {
  return host === domain || host.endsWith("." + domain);
}
