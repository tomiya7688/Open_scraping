import { decideRetry, parseRetryAfter } from "@open-scraping/core";
import { exchangeHttpGet, type HttpExchangeOptions, type HttpGetRequest } from "./http-exchange.js";
import { connectVerifiedTarget, type ConnectVerifiedTargetResult } from "./verified-egress.js";

/*
{
  "責務": "fetchWithRetry が接続に使う接続先・許可の型と、接続オプションの型を表す",
  "補足": "connectVerifiedTarget の引数型から取り出す。既定の接続関数と同じ形の関数を注入できるようにするため"
}
*/
type ConnectTarget = Parameters<typeof connectVerifiedTarget>[0];
type ConnectGrant = Parameters<typeof connectVerifiedTarget>[1];
type ConnectVerifiedOptions = NonNullable<Parameters<typeof connectVerifiedTarget>[2]>;

/*
{
  "責務": "接続関数の型（connectVerifiedTarget と同じ形）",
  "引数": "target: 接続先 / grant: 許可 / options: 接続オプション",
  "戻り値": "Promise<ConnectVerifiedTargetResult>"
}
*/
export type FetchConnectFn = (
  target: ConnectTarget,
  grant: ConnectGrant,
  options: ConnectVerifiedOptions
) => Promise<ConnectVerifiedTargetResult>;

/*
{
  "責務": "onAttempt に渡す1試行分の記録",
  "フィールド": "attempt: 試行番号（1始まり） / startedAt: 試行を始めた時刻（now() の値） / outcome: started・succeeded・failed のいずれか / reason（任意）: failed のときの理由。途中の試行で再試行する場合は原因（connect_failed・exchange_failed・status_<番号>）、最後の試行なら返り値の reason / status（任意）: succeeded のときの HTTP ステータス / retrying（任意）: failed のうち、この失敗の後に再試行する場合だけ true",
  "補足": "ジャーナルへの記録は呼び出し側が行う"
}
*/
export type FetchAttemptRecord = {
  attempt: number;
  startedAt: number;
  outcome: "started" | "succeeded" | "failed";
  reason?: string;
  status?: number;
  retrying?: true;
};

/*
{
  "責務": "fetchWithRetry の任意設定",
  "フィールド": "connectOptions（connectVerifiedTarget の options。lookup・timeoutMs・ca） / exchangeOptions（exchangeHttpGet の options） / maxAttempts（整数1以上、既定3） / baseDelayMs（整数0以上、既定500） / now（現在時刻の関数、既定 Date.now） / sleep（待機の関数、既定は setTimeout） / onAttempt（試行の開始と結果の通知） / connect（接続関数、既定は connectVerifiedTarget。試験で差し替える）"
}
*/
export type FetchOnceOptions = {
  connectOptions?: ConnectVerifiedOptions;
  exchangeOptions?: HttpExchangeOptions;
  maxAttempts?: number;
  baseDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onAttempt?: (record: FetchAttemptRecord) => void;
  connect?: FetchConnectFn;
};

/*
{
  "責務": "fetchWithRetry の結果。成功（2xx・3xx）か失敗かを表す",
  "フィールド": "成功時は ok:true, status, headers, body, attempts（3xx の場合は redirect:true と location）。失敗時は ok:false, reason（connect_failed・http_error・retries_exhausted・not_retryable・invalid_request のいずれか）, attempts, lastStatus（最後に受けたステータス、無ければ省略）, detail"
}
*/
export type FetchWithRetryResult =
  | {
      ok: true;
      status: number;
      headers: Record<string, string>;
      body: Buffer;
      attempts: number;
      redirect?: true;
      location?: string;
    }
  | {
      ok: false;
      reason: "connect_failed" | "http_error" | "retries_exhausted" | "not_retryable" | "invalid_request";
      attempts: number;
      lastStatus?: number;
      detail: string;
    };

// 既定値
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 500;

/*
{
  "責務": "1試行の結果を、接続失敗・交換失敗・応答のいずれかで表す（内部用）",
  "フィールド": "kind: connect_failed / exchange_failed / response。connect_failed は detail を持つ。exchange_failed は reason（exchangeHttpGet の失敗理由）と detail を持つ。response は status, headers, body を持つ"
}
*/
type AttemptOutcome =
  | { kind: "connect_failed"; detail: string }
  | { kind: "exchange_failed"; reason: string; detail: string }
  | { kind: "response"; status: number; headers: Record<string, string>; body: Buffer };

/*
{
  "責務": "接続先へ1回だけ接続して GET を送り、応答または失敗を返す（内部用）",
  "処理": "connect で接続する。失敗なら connect_failed を返す。成功なら exchangeHttpGet で GET を送る。終了時（成功・失敗とも）に socket を閉じる。exchangeHttpGet の失敗は、その reason を持たせた exchange_failed を返す",
  "引数": "connect: 接続関数 / target: 接続先 / grant: 許可 / request: GET 要求 / connectOptions: 接続オプション（未指定は空） / exchangeOptions: 交換オプション（未指定は空）",
  "戻り値": "Promise<AttemptOutcome>",
  "副作用": "接続を1本開き、終了時に閉じる",
  "エラー": "例外は投げない（接続関数が例外を投げた場合はそのまま伝わる）"
}
*/
async function attemptOnce(
  connect: FetchConnectFn,
  target: ConnectTarget,
  grant: ConnectGrant,
  request: HttpGetRequest,
  connectOptions: ConnectVerifiedOptions | undefined,
  exchangeOptions: HttpExchangeOptions | undefined
): Promise<AttemptOutcome> {
  const connected = await connect(target, grant, connectOptions ?? {});
  if (!connected.ok) {
    return { kind: "connect_failed", detail: `${connected.reason}: ${connected.detail}` };
  }
  const socket = connected.socket;
  try {
    const exchanged = await exchangeHttpGet(socket, request, exchangeOptions ?? {});
    if (!exchanged.ok) {
      return { kind: "exchange_failed", reason: exchanged.reason, detail: `${exchanged.reason}: ${exchanged.detail}` };
    }
    return { kind: "response", status: exchanged.status, headers: exchanged.headers, body: exchanged.body };
  } finally {
    // 要求は Connection: close なので、応答を受けた後は接続を閉じる
    socket.destroy();
  }
}

/*
{
  "責務": "整数の任意設定を既定値で補い、型と下限を検査する",
  "処理": "undefined は既定値にする。それ以外は整数であることを確かめ、下限未満なら RangeError にする",
  "引数": "value: 利用者が渡した値 / fallback: 既定値 / name: エラー表示用の名前 / min: 下限",
  "戻り値": "確定した整数",
  "副作用": "なし",
  "エラー": "整数でない場合 TypeError、下限未満の場合 RangeError を投げる"
}
*/
function readIntegerOption(value: unknown, fallback: number, name: string, min: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`${name} は整数である必要があります`);
  }
  if (value < min) {
    throw new RangeError(`${name} は ${min} 以上である必要があります`);
  }
  return value;
}

/*
{
  "責務": "任意の関数設定が関数であることを確認する",
  "処理": "undefined なら何もしない。関数でなければ TypeError を投げる",
  "引数": "value: 利用者が渡した値 / name: エラー表示用の名前",
  "戻り値": "なし",
  "副作用": "なし",
  "エラー": "関数でない場合 TypeError を投げる"
}
*/
function checkOptionalFunction(value: unknown, name: string): void {
  if (value !== undefined && typeof value !== "function") {
    throw new TypeError(`${name} は関数である必要があります`);
  }
}

/*
{
  "責務": "接続・GET・再試行判定・待機を1つにまとめ、接続先へ1回の取得を行う（再試行付き）",
  "処理": "1) 引数を検査する。2) 試行ごとに started を通知し、attemptOnce で接続して GET を送る。3) 2xx は成功、3xx は redirect として成功（追わない）、429 と 5xx と接続・交換の失敗は再試行対象、それ以外の 4xx は http_error で恒久失敗とする。4) 成功・恒久失敗は succeeded か failed を通知して終える（succeeded には status を付ける）。5) 交換の失敗が invalid_request（要求の不備）なら、何度送っても直らないため再試行せず、failed を通知して invalid_request で終える。6) 再試行対象は decideRetry で判定する（Retry-After は parseRetryAfter で読む）。retry:false なら failed を通知して終える。retry:true なら retrying:true 付きの failed を通知してから sleep(delayMs) し、次の試行へ進む",
  "引数": "target: 接続先（connectVerifiedTarget にそのまま渡す） / grant: 許可（同上） / request: GET 要求（exchangeHttpGet にそのまま渡す。host・path・headers） / options: FetchOnceOptions（省略可）",
  "戻り値": "Promise<FetchWithRetryResult>。成功なら { ok:true, status, headers, body, attempts }（3xx は redirect:true と location を含む）。失敗なら { ok:false, reason, attempts, lastStatus?, detail }。reason は connect_failed（接続の最後の失敗）・http_error（4xx 恒久）・retries_exhausted（再試行しても失敗）・not_retryable・invalid_request（要求の不備。1回で終わる）のいずれか",
  "副作用": "接続を開いて閉じる。再試行の間は sleep を待つ。onAttempt を呼ぶ",
  "エラー": "例外は投げない。ただし引数の型が不正（maxAttempts・baseDelayMs が整数でない、now・sleep・connect・onAttempt が関数でない等）は TypeError、maxAttempts が1未満・baseDelayMs が負は RangeError を投げる（返す Promise が reject する）"
}
*/
export async function fetchWithRetry(
  target: ConnectTarget,
  grant: ConnectGrant,
  request: HttpGetRequest,
  options: FetchOnceOptions = {}
): Promise<FetchWithRetryResult> {
  // 引数の検査（不正なら接続前に止める）
  const maxAttempts = readIntegerOption(options.maxAttempts, DEFAULT_MAX_ATTEMPTS, "maxAttempts", 1);
  const baseDelayMs = readIntegerOption(options.baseDelayMs, DEFAULT_BASE_DELAY_MS, "baseDelayMs", 0);
  checkOptionalFunction(options.now, "now");
  checkOptionalFunction(options.sleep, "sleep");
  checkOptionalFunction(options.connect, "connect");
  checkOptionalFunction(options.onAttempt, "onAttempt");

  // 未指定の関数は既定の実装にする
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const connect: FetchConnectFn = options.connect ?? connectVerifiedTarget;
  const notify = options.onAttempt;

  for (let attempt = 1; ; attempt += 1) {
    const startedAt = now();
    notify?.({ attempt, startedAt, outcome: "started" });

    const outcome = await attemptOnce(
      connect,
      target,
      grant,
      request,
      options.connectOptions,
      options.exchangeOptions
    );

    // 応答が得られた場合の判定（成功・リダイレクト・恒久失敗・再試行対象）
    if (outcome.kind === "response") {
      const { status, headers, body } = outcome;
      if (status >= 200 && status < 300) {
        notify?.({ attempt, startedAt, outcome: "succeeded", status });
        return { ok: true, status, headers, body, attempts: attempt };
      }
      if (status >= 300 && status < 400) {
        // リダイレクトは追わず、呼び出し側へ渡す
        notify?.({ attempt, startedAt, outcome: "succeeded", status });
        const location = headers["location"];
        return {
          ok: true,
          status,
          headers,
          body,
          attempts: attempt,
          redirect: true,
          ...(location !== undefined ? { location } : {}),
        };
      }
      if (status !== 429 && status < 500) {
        // 429 以外の 4xx は恒久失敗として再試行しない
        notify?.({ attempt, startedAt, outcome: "failed", reason: "http_error" });
        return { ok: false, reason: "http_error", attempts: attempt, lastStatus: status, detail: `HTTP ${status}` };
      }
    }

    // 要求の不備は何度送っても直らないため、再試行せず恒久失敗で終える
    if (outcome.kind === "exchange_failed" && outcome.reason === "invalid_request") {
      notify?.({ attempt, startedAt, outcome: "failed", reason: "invalid_request" });
      return { ok: false, reason: "invalid_request", attempts: attempt, detail: outcome.detail };
    }

    // ここに来るのは再試行対象（429・5xx・接続失敗・交換失敗）
    const nowMs = now();
    const isConnectFailure = outcome.kind === "connect_failed";
    const status = outcome.kind === "response" ? outcome.status : undefined;
    const retryAfterMs =
      outcome.kind === "response" ? parseRetryAfter(outcome.headers["retry-after"], nowMs) : undefined;
    const detail = outcome.kind === "response" ? `HTTP ${outcome.status}` : outcome.detail;
    const cause = isConnectFailure
      ? "connect_failed"
      : status !== undefined
        ? `status_${status}`
        : "exchange_failed";

    const decision = decideRetry({
      ...(status !== undefined ? { status } : {}),
      networkError: status === undefined,
      attempt,
      maxAttempts,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      nowMs,
      baseDelayMs,
    });

    if (!decision.retry) {
      // 最後の試行。理由は最後の失敗の種類から決める
      let reason: "connect_failed" | "retries_exhausted" | "not_retryable";
      if (decision.reason === "not_retryable") reason = "not_retryable";
      else if (isConnectFailure) reason = "connect_failed";
      else reason = "retries_exhausted";
      notify?.({ attempt, startedAt, outcome: "failed", reason });
      return {
        ok: false,
        reason,
        attempts: attempt,
        ...(status !== undefined ? { lastStatus: status } : {}),
        detail,
      };
    }

    // 次の試行へ進む前に待つ（失敗の記録を残してから待つ）
    notify?.({ attempt, startedAt, outcome: "failed", reason: cause, retrying: true });
    await sleep(decision.delayMs);
  }
}
