// 応答本文の上限（復号後のバイト数）。1MiB を超える応答は除外する。
const MAX_BODY_BYTES = 1024 * 1024;

/*
{
  "責務": { "parseMediaType": "Content-Type からメディアタイプ部分（パラメータ除去・小文字）を取り出す" },
  "処理": [
    "; より後のパラメータを捨てる",
    "前後の空白を除き、小文字にする"
  ],
  "引数": { "contentType": "Content-Type の値（null や非文字列も可）" },
  "戻り値": "メディアタイプの文字列。取り出せなければ空文字",
  "補足": "charset などのパラメータは判定に使わない"
}
*/
function parseMediaType(contentType) {
  if (typeof contentType !== "string") return "";
  return contentType.split(";")[0].trim().toLowerCase();
}

/*
{
  "責務": { "isJsonMediaType": "メディアタイプが JSON かどうかを判定する" },
  "処理": [
    "メディアタイプを取り出す",
    "application/json と完全一致するか、+json で終わるかを返す"
  ],
  "引数": { "contentType": "Content-Type の値（null や非文字列も可）" },
  "戻り値": "JSON とみなせれば true、それ以外は false",
  "補足": "application/ld+json も +json として JSON 扱いにする"
}
*/
function isJsonMediaType(contentType) {
  const mediaType = parseMediaType(contentType);
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

/*
{
  "責務": { "isSuccessStatus": "HTTP ステータスが 2xx かどうかを判定する" },
  "処理": [ "数値で 200 以上 300 未満かを返す" ],
  "引数": { "status": "HTTP ステータスコード（数値）" },
  "戻り値": "2xx なら true、それ以外は false",
  "補足": "整数でない値は 2xx とみなさない"
}
*/
function isSuccessStatus(status) {
  return Number.isInteger(status) && status >= 200 && status < 300;
}

/*
{
  "責務": { "decodeBody": "body_base64 を Buffer に復号する" },
  "処理": [ "Node の Buffer で base64 として復号する" ],
  "引数": { "bodyBase64": "base64 文字列" },
  "戻り値": "復号したバイト列（Buffer）",
  "補足": "不正な文字は Buffer の既定動作で無視される"
}
*/
function decodeBody(bodyBase64) {
  return Buffer.from(bodyBase64, "base64");
}

/*
{
  "責務": { "parseJsonBody": "復号済みバイト列を UTF-8 の JSON として解析する" },
  "処理": [
    "UTF-8 文字列にする",
    "JSON.parse で解析する",
    "失敗した場合は ok:false を返す"
  ],
  "引数": { "buffer": "復号済みの本文（Buffer）" },
  "戻り値": "{ ok:true, value } または { ok:false, reason:'INVALID_JSON' }",
  "補足": "例外は外へ投げず、個別の失敗として呼び出し側に返す"
}
*/
function parseJsonBody(buffer) {
  try {
    return { ok: true, value: JSON.parse(buffer.toString("utf8")) };
  } catch {
    return { ok: false, reason: "INVALID_JSON" };
  }
}

/*
{
  "責務": { "isGraphqlRequestBody": "JSON 本文が GraphQL の要求（query 文字列を持つオブジェクト）かを判定する" },
  "処理": [
    "値が配列でない通常のオブジェクトかを確かめる",
    "query が文字列かを確かめる"
  ],
  "引数": { "value": "JSON.parse 済みの値" },
  "戻り値": "GraphQL の要求とみなせれば true、それ以外は false",
  "補足": "バッチ形式（配列）の GraphQL 要求は対象外とする"
}
*/
function isGraphqlRequestBody(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    typeof value.query === "string";
}

/*
{
  "責務": { "toExcluded": "除外した記録を excluded の形にする" },
  "処理": [ "url, method, status と理由を 1 つのオブジェクトにまとめる" ],
  "引数": {
    "record": "元の記録（オブジェクト）",
    "reason": "除外理由の安定したコード"
  },
  "戻り値": "{ url, method, status, reason } のオブジェクト",
  "補足": "記録の値が欠けている場合は null を入れる"
}
*/
function toExcluded(record, reason) {
  return {
    url: typeof record.url === "string" ? record.url : null,
    method: typeof record.method === "string" ? record.method : null,
    status: Number.isInteger(record.status) ? record.status : null,
    reason
  };
}

/*
{
  "責務": { "classifyRecord": "1 件の応答記録を JSON または GraphQL に分類し、取り出す" },
  "処理": [
    "先に Content-Type を見て、JSON でない応答は対象外として何も返さない（サイズとステータスも見ない）",
    "JSON の応答に対して、2xx 以外は NON_2XX_STATUS として除外する",
    "JSON の応答で、復号後のサイズが 1MiB を超えれば BODY_TOO_LARGE として除外する",
    "解析に失敗した JSON は INVALID_JSON として除外する",
    "POST かつ JSON の本文が query を持つなら graphql として operationName と variables を取り出す",
    "それ以外の JSON は json として値を取り出す"
  ],
  "引数": { "record": "{ url, method, status, content_type, body_base64 } の記録" },
  "戻り値": "{ kind:'response', response } か { kind:'excluded', excluded } か null（対象外）",
  "補足": "GraphQL の判定には POST と JSON の Content-Type の両方を必要とする"
}
*/
function classifyRecord(record) {
  // JSON でも GraphQL でもない応答は、サイズとステータスに関係なく対象外にする
  if (!isJsonMediaType(record.content_type)) return null;

  if (!isSuccessStatus(record.status)) {
    return { kind: "excluded", excluded: toExcluded(record, "NON_2XX_STATUS") };
  }

  const body = decodeBody(record.body_base64);
  if (body.length > MAX_BODY_BYTES) {
    return { kind: "excluded", excluded: toExcluded(record, "BODY_TOO_LARGE") };
  }

  const parsed = parseJsonBody(body);
  if (!parsed.ok) {
    return { kind: "excluded", excluded: toExcluded(record, parsed.reason) };
  }

  // POST の JSON 本文に query があれば GraphQL として分類する
  if (typeof record.method === "string" && record.method.toUpperCase() === "POST" &&
      isGraphqlRequestBody(parsed.value)) {
    const { operationName, variables } = parsed.value;
    return {
      kind: "response",
      response: {
        kind: "graphql",
        url: record.url,
        status: record.status,
        value: {
          operationName: typeof operationName === "string" ? operationName : null,
          variables: variables === undefined ? null : variables
        }
      }
    };
  }

  return {
    kind: "response",
    response: { kind: "json", url: record.url, status: record.status, value: parsed.value }
  };
}

/*
{
  "責務": { "normalize_responses": "取得済みの応答記録から JSON と GraphQL の応答を取り出す純粋関数" },
  "処理": [
    "records が配列でなければ INVALID_RECORDS の失敗を返す",
    "各記録を順に classifyRecord で分類する",
    "記録がオブジェクトでなければ INVALID_RECORD として除外する",
    "responses と excluded に振り分けて返す"
  ],
  "引数": {
    "records": "{ url, method, status, content_type, body_base64 } の配列"
  },
  "戻り値": "{ ok:true, responses, excluded } または { ok:false, reason:'INVALID_RECORDS' }",
  "副作用": "なし（ネットワーク・ファイルには触れない）",
  "エラー": {
    "INVALID_RECORDS": "records が配列でない",
    "INVALID_RECORD": "個々の記録がオブジェクトでない、または body_base64 が文字列でない（excluded に入る）",
    "NON_2XX_STATUS": "status が 2xx 以外（excluded に入る）",
    "BODY_TOO_LARGE": "復号後の本文が 1MiB を超える（excluded に入る）",
    "INVALID_JSON": "JSON の本文が解析できない（excluded に入る）"
  },
  "補足": [
    "responses の kind は json か graphql",
    "JSON でも GraphQL でもない Content-Type の記録は responses にも excluded にも入れない",
    "個々の失敗は excluded に入り、全体は成功のままにする"
  ]
}
*/
export function normalize_responses(records) {
  if (!Array.isArray(records)) return { ok: false, reason: "INVALID_RECORDS" };

  const responses = [];
  const excluded = [];

  for (const record of records) {
    if (record === null || typeof record !== "object" || typeof record.body_base64 !== "string") {
      excluded.push(toExcluded(record ?? {}, "INVALID_RECORD"));
      continue;
    }

    const result = classifyRecord(record);
    if (result === null) continue;
    if (result.kind === "excluded") excluded.push(result.excluded);
    else responses.push(result.response);
  }

  return { ok: true, responses, excluded };
}
