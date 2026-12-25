/*
  純粋な判定だけを行います。通信・ファイル書込・Date.now の直接呼び出しはありません。
  時計の値はすべて引数で受け取ります。
*/

// 記録を許可するURLのスキーマ
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

/*
{
  "責務": "同一ホストへの次回要求の許可時刻を、最小間隔に基づいて計算する",
  "処理": "引数を検証し、前回要求が無ければ現在時刻を許可時刻とする。前回要求がある場合は max(現在時刻, 前回要求時刻 + 最小間隔) を計算し、Number.MAX_SAFE_INTEGER で頭打ちにして有限値を保つ。待ち時間も同じ上限で頭打ちにする",
  "引数": "{ host: 空でない文字列, lastRequestAt: 前回要求時刻(ms)。無い場合は null または undefined, minIntervalMs: 0以上の有限数(ms), nowMs: 有限数(ms) }",
  "戻り値": "成功時 { ok: true, allowedAt: 許可時刻(ms), waitMs: nowMs からの待ち時間(ms) }。失敗時 { ok: false, reason: 理由文字列 }",
  "副作用": "なし",
  "エラー": "例外は投げず、不正な引数は reason で返す（host_invalid, min_interval_invalid, now_invalid, last_request_at_invalid）",
  "補足": "host はキーとして検証のみ行い、計算には使わない。呼び出し側がホストごとの lastRequestAt を渡す前提"
}
*/
export function nextAllowedAt({ host, lastRequestAt, minIntervalMs, nowMs } = {}) {
  // 引数の検証。例外ではなく reason で返す
  if (typeof host !== "string" || host.trim() === "") {
    return { ok: false, reason: "host_invalid" };
  }
  if (!Number.isFinite(minIntervalMs) || minIntervalMs < 0) {
    return { ok: false, reason: "min_interval_invalid" };
  }
  if (!Number.isFinite(nowMs)) {
    return { ok: false, reason: "now_invalid" };
  }
  // 前回要求が無い場合は、現在時刻にすぐ要求できる
  if (lastRequestAt === undefined || lastRequestAt === null) {
    return { ok: true, allowedAt: nowMs, waitMs: 0 };
  }
  if (!Number.isFinite(lastRequestAt)) {
    return { ok: false, reason: "last_request_at_invalid" };
  }
  // 最小間隔を守る時刻と現在時刻の遅い方を許可時刻とする。合計がオーバーフローして Infinity になるのを防ぐため上限で頭打ちにする
  const allowedAt = Math.min(Math.max(nowMs, lastRequestAt + minIntervalMs), Number.MAX_SAFE_INTEGER);
  // 待ち時間も極端な値で Infinity にならないよう同じ上限で頭打ちにする
  const waitMs = Math.min(allowedAt - nowMs, Number.MAX_SAFE_INTEGER);
  return { ok: true, allowedAt, waitMs };
}

/*
{
  "責務": "取得元（url, host, requestedAt, status）を記録した新しい配列を返す",
  "処理": "引数を検証し、url から host を取り出して記録項目を作る。元の配列はコピーせず変更せず、末尾に項目を足した新しい配列を返す",
  "引数": "log: 既存の記録配列（省略可否は呼び出し側で決める。配列であること）, entry: { url: http/https の絶対URL文字列, requestedAt: 有限数(ms), status: 100〜599の整数または null（応答が無い場合）}",
  "戻り値": "成功時 { ok: true, log: 新しい配列 }。失敗時 { ok: false, reason: 理由文字列 }",
  "副作用": "なし（引数の配列・項目は変更しない）",
  "エラー": "例外は投げず reason で返す（log_not_array, entry_not_object, url_invalid, url_scheme_unsupported, requested_at_invalid, status_invalid）",
  "補足": "host は URL の hostname を小文字化したもの。ポート番号は含めない"
}
*/
export function recordRequest(log, entry) {
  // 既存記録の検証
  if (!Array.isArray(log)) {
    return { ok: false, reason: "log_not_array" };
  }
  if (entry === null || typeof entry !== "object") {
    return { ok: false, reason: "entry_not_object" };
  }
  const { url, requestedAt, status } = entry;
  // URL の検証と host の取り出し
  if (typeof url !== "string") {
    return { ok: false, reason: "url_invalid" };
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "url_invalid" };
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return { ok: false, reason: "url_scheme_unsupported" };
  }
  if (!Number.isFinite(requestedAt)) {
    return { ok: false, reason: "requested_at_invalid" };
  }
  // 応答が無い場合は null を許す
  if (status !== null && !(Number.isInteger(status) && status >= 100 && status <= 599)) {
    return { ok: false, reason: "status_invalid" };
  }
  const record = { url, host: parsed.hostname.toLowerCase(), requestedAt, status };
  // 元の配列は変更せず、新しい配列を返す
  return { ok: true, log: [...log, record] };
}
