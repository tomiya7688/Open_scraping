/*
{
  "責務": "再試行判定の入力を表す",
  "フィールド": "status: HTTP ステータス（省略可） / networkError: ネットワークエラーかどうか（省略可） / attempt: 今回の試行番号（1以上の整数） / maxAttempts: 最大試行回数（1以上の整数） / retryAfterMs: サーバ指定の待ち時間（ミリ秒、数または null、省略可） / nowMs: 現在時刻（ミリ秒、引数で受け取る） / baseDelayMs: 指数バックオフの基準遅延（ミリ秒、0以上の整数）",
  "補足": "時刻と乱数は読まない純粋な入力型"
}
*/
export type RetryDecisionInput = {
  status?: number;
  networkError?: boolean;
  attempt: number;
  maxAttempts: number;
  retryAfterMs?: number | null;
  nowMs: number;
  baseDelayMs: number;
};

/*
{
  "責務": "再試行判定の結果を表す",
  "フィールド": "retry=false なら reason（not_retryable または attempts_exhausted） / retry=true なら delayMs（待ち時間、ミリ秒）と nextAttemptAt（次回試行時刻、ミリ秒）",
  "補足": "入力不正は戻り値ではなく例外で示す"
}
*/
export type RetryDecision =
  | { retry: false; reason: "not_retryable" | "attempts_exhausted" }
  | { retry: true; delayMs: number; nextAttemptAt: number };

// Retry-After の上限（秒）。1日を超える指定は1日として扱う
const RETRY_AFTER_MAX_SECONDS = 86400;
// 再試行遅延の上限（ミリ秒）。1時間を超える遅延は1時間として扱う
const RETRY_DELAY_MAX_MS = 3600000;
// 再試行対象の HTTP ステータス
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504]);
// IMF-fixdate 形式（例: Wed, 21 Oct 2026 07:28:00 GMT）の判定に使う
const IMF_FIXDATE_PATTERN = /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/*
{
  "責務": "HTTP の Retry-After ヘッダの値を、再試行可能になる時刻（ミリ秒）に変換する",
  "処理": "undefined や文字列以外は null を返す。非負の整数なら秒数として nowMs に加算する。IMF-fixdate 形式なら、その時刻を Date.parse で求める。日付が nowMs より前なら nowMs とする。どちらでもなければ null を返す。秒数と日付のどちらも、nowMs から 86400 秒を超える時刻には切り捨てる。I/O と現在時刻の取得は行わない",
  "引数": "value: Retry-After ヘッダの値（文字列または undefined） / nowMs: 現在時刻（ミリ秒、引数で受け取る）",
  "戻り値": "再試行可能になる時刻（ミリ秒）、解釈できない場合は null",
  "エラー": "例外は投げない。不正な値は null で表す",
  "補足": "負の数・小数・空文字は null とする。nowMs が有限な数でない場合も null とする"
}
*/
export function parseRetryAfter(value: string | undefined, nowMs: number): number | null {
  // 値がなければ解釈できない（例外は投げない）
  if (typeof value !== "string" || typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return null;
  }
  const text = value.trim();
  // 上限時刻（nowMs から1日後）。秒数でも日付でもこれを超えない
  const capMs = nowMs + RETRY_AFTER_MAX_SECONDS * 1000;

  // 非負の整数は秒数として扱う
  if (/^\d+$/.test(text)) {
    const seconds = Math.min(Number(text), RETRY_AFTER_MAX_SECONDS);
    return nowMs + seconds * 1000;
  }

  // IMF-fixdate 以外（負数・小数・その他の文字列）は解釈しない
  if (!IMF_FIXDATE_PATTERN.test(text)) {
    return null;
  }
  const dateMs = Date.parse(text);
  if (Number.isNaN(dateMs)) {
    return null;
  }
  // 過去の日付は今すぐ再試行できる時刻（nowMs）とする
  return Math.min(Math.max(dateMs, nowMs), capMs);
}

/*
{
  "責務": "再試行するかどうかと、再試行する場合の待ち時間を判定する",
  "処理": "入力を検証する。status が 429・500・502・503・504 のいずれか、または networkError が true なら再試行対象とする。対象外なら not_retryable を返す。対象でも attempt が maxAttempts 以上なら attempts_exhausted を返す。再試行する場合、retryAfterMs が数ならそれから nowMs を引いた値（0未満は0）を待ち時間とし、なければ baseDelayMs * 2^(attempt-1) とする。待ち時間は 3600000 ミリ秒で切り、nextAttemptAt = nowMs + delayMs を返す。I/O と現在時刻の取得は行わない",
  "引数": "input: 再試行判定の入力（RetryDecisionInput）",
  "戻り値": "再試行しない場合 { retry: false, reason }、再試行する場合 { retry: true, delayMs, nextAttemptAt }",
  "エラー": "attempt・maxAttempts が整数でない場合、baseDelayMs が整数でない場合、nowMs が有限でない場合、retryAfterMs が有限な数・null・undefined でない場合は TypeError を投げる。attempt・maxAttempts が1未満、baseDelayMs が負の場合は RangeError を投げる。status・networkError の型が不正な場合も TypeError を投げる",
  "補足": "判定順は再試行対象かどうかを先に見る。対象外の恒久エラーは試行回数に関係なく not_retryable とする"
}
*/
export function decideRetry(input: RetryDecisionInput): RetryDecision {
  // 入力の検査（要素を読んだ後に止めるため、先に全項目を確かめる）
  if (typeof input !== "object" || input === null) {
    throw new TypeError("input: オブジェクトが必要です");
  }
  const { status, networkError, attempt, maxAttempts, retryAfterMs, nowMs, baseDelayMs } = input;

  if (status !== undefined && typeof status !== "number") {
    throw new TypeError("status: 数値が必要です");
  }
  if (networkError !== undefined && typeof networkError !== "boolean") {
    throw new TypeError("networkError: 真偽値が必要です");
  }
  readPositiveInteger(attempt, "attempt");
  readPositiveInteger(maxAttempts, "maxAttempts");
  readNonNegativeInteger(baseDelayMs, "baseDelayMs");
  readFiniteNumber(nowMs, "nowMs");
  if (retryAfterMs !== undefined && retryAfterMs !== null) {
    readFiniteNumber(retryAfterMs, "retryAfterMs");
  }

  // 恒久エラーや成功は、試行回数に関係なく再試行しない
  const retryable = (status !== undefined && RETRYABLE_STATUSES.has(status)) || networkError === true;
  if (!retryable) {
    return { retry: false, reason: "not_retryable" };
  }
  // 再試行対象でも上限に達していれば打ち切る
  if (attempt >= maxAttempts) {
    return { retry: false, reason: "attempts_exhausted" };
  }

  // サーバ指定があれば現在時刻からの差分を優先する（過去なら0）
  let delayMs: number;
  if (typeof retryAfterMs === "number") {
    delayMs = Math.max(0, retryAfterMs - nowMs);
  } else {
    // 指数バックオフ（baseDelayMs が0なら、Infinity との積による NaN を避けて0とする）
    delayMs = baseDelayMs === 0 ? 0 : baseDelayMs * 2 ** (attempt - 1);
  }
  delayMs = Math.min(delayMs, RETRY_DELAY_MAX_MS);

  return { retry: true, delayMs, nextAttemptAt: nowMs + delayMs };
}

/*
{
  "責務": "値が1以上の整数であることを確認する",
  "処理": "number・整数・1以上を順に確かめ、満たさなければ TypeError か RangeError を投げる。満たせば何もしない",
  "引数": "value: 検査対象の値 / where: エラー表示用の名前",
  "戻り値": "なし",
  "エラー": "整数でない場合 TypeError、1未満の場合 RangeError を投げる"
}
*/
function readPositiveInteger(value: unknown, where: string): void {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`${where}: 整数が必要です`);
  }
  if (value < 1) {
    throw new RangeError(`${where}: 1以上が必要です`);
  }
}

/*
{
  "責務": "値が0以上の整数であることを確認する",
  "処理": "number・整数・0以上を順に確かめ、満たさなければ TypeError か RangeError を投げる。満たせば何もしない",
  "引数": "value: 検査対象の値 / where: エラー表示用の名前",
  "戻り値": "なし",
  "エラー": "整数でない場合 TypeError、負の場合 RangeError を投げる"
}
*/
function readNonNegativeInteger(value: unknown, where: string): void {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`${where}: 整数が必要です`);
  }
  if (value < 0) {
    throw new RangeError(`${where}: 0以上が必要です`);
  }
}

/*
{
  "責務": "値が有限な数であることを確認する",
  "処理": "number かつ有限であることを確かめ、満たさなければ TypeError を投げる。満たせば何もしない",
  "引数": "value: 検査対象の値 / where: エラー表示用の名前",
  "戻り値": "なし",
  "エラー": "数値でない・有限でない場合 TypeError を投げる"
}
*/
function readFiniteNumber(value: unknown, where: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${where}: 有限な数が必要です`);
  }
}
