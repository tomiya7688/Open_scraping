import { isIPv6 } from "node:net";
import {
  decideRetry,
  parseRetryAfter,
  recordFailure,
  selectRoute,
  type AcquisitionFailure,
  type AcquisitionFailureReason,
  type AcquisitionRoute,
  type AcquisitionRouteState,
  type ExecutionJournal,
  type SharedBudget,
} from "@open-scraping/core";
import type { FetchConnectFn, FetchOnceOptions } from "./fetch-once.js";
import { exchangeHttpGet, type HttpExchangeResult } from "./http-exchange.js";
import { normalizeTargetUrl, type NormalizedTarget } from "./network-policy.js";
import { connectVerifiedTarget } from "./verified-egress.js";

/*
{
  "責務": "fetchAcquisition の接続先と許可を表す",
  "フィールド": "host: ホスト名またはIPアドレス / port: ポート番号（1〜65535） / path（任意）: 取得するパス。/ で始まる。既定は / / grant（任意）: connectVerifiedTarget に渡す許可"
}
*/
export type AcquisitionTarget = {
  host: string;
  port: number;
  path?: string;
  grant?: { allowedCidrs?: string[] };
};

/*
{
  "責務": "fetchAcquisition の入力を表す",
  "フィールド": "routes: 候補の経路 / required: 必要な capability / target: 接続先と許可 / timeoutMs: 1試行の接続とGETのそれぞれの制限時間（1以上の整数） / budget（任意）: 試行ごとに1を予約する共有予算 / journal（任意）: 記録先のジャーナルとノードID / maxAttempts（任意）: 1経路の最大試行回数。既定3 / baseDelayMs（任意）: 再試行の基準遅延。既定500 / connectOptions（任意）: 名前解決と追加CA / connect・sleep・now（任意）: 接続・待機・時刻の関数（試験で差し替える）"
}
*/
export type AcquisitionFetchOptions = {
  routes: readonly AcquisitionRoute[];
  required: readonly string[];
  target: AcquisitionTarget;
  timeoutMs: number;
  budget?: Pick<SharedBudget, "reserve" | "release">;
  journal?: { log: ExecutionJournal; nodeId: string };
  maxAttempts?: number;
  baseDelayMs?: number;
  connectOptions?: Omit<NonNullable<FetchOnceOptions["connectOptions"]>, "timeoutMs">;
  connect?: FetchConnectFn;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/*
{
  "責務": "取得に成功したときの HTTP 応答を表す",
  "フィールド": "status: 2xx または 3xx のステータス / headers: 小文字キーのヘッダ / body: 本文"
}
*/
export type AcquisitionResponse = { status: number; headers: Record<string, string>; body: Buffer };

/*
{
  "責務": "fetchAcquisition が失敗した理由の種類を表す",
  "値": "invalid_input: 入力が不正 / no_route: 試せる経路が無い（全経路の失敗を含む） / budget_exhausted: 予算を予約できない / destination_denied: 接続先が許可されていない / internal_error: 想定外の例外"
}
*/
export type AcquisitionFetchFailureReason =
  | "invalid_input"
  | "no_route"
  | "budget_exhausted"
  | "destination_denied"
  | "internal_error";

/*
{
  "責務": "fetchAcquisition の結果を表す",
  "値": "成功: { ok: true, response, route }。route は成功した経路の id / 失敗: { ok: false, reason, routeFailures, detail }。routeFailures は失敗した経路と理由の記録順の一覧、detail は人が読む説明"
}
*/
export type AcquisitionFetchResult =
  | { ok: true; response: AcquisitionResponse; route: string }
  | { ok: false; reason: AcquisitionFetchFailureReason; routeFailures: AcquisitionFailure[]; detail: string };

/*
{
  "責務": "1経路の取得結果を表す（内部用）",
  "値": "success: 応答を得た / route_failed: 経路の失敗。次の経路へ進む / stop: 経路を替えても直らないため取得全体を止める"
}
*/
type RouteOutcome =
  | { kind: "success"; response: AcquisitionResponse; attempts: number }
  | { kind: "route_failed"; reason: AcquisitionFailureReason }
  | { kind: "stop"; reason: "budget_exhausted" | "destination_denied"; detail: string };

/*
{
  "責務": "検査済みで既定値を補った、1経路の取得に使う設定を表す（内部用）",
  "フィールド": "target: 正規化済みの接続先 / hostHeader: Host ヘッダの値 / path: 取得するパス / source: 呼び出し側の入力 / maxAttempts・baseDelayMs: 再試行の設定 / connect・sleep・now: 使用する関数"
}
*/
type FetchContext = {
  target: NormalizedTarget;
  hostHeader: string;
  path: string;
  source: AcquisitionFetchOptions;
  maxAttempts: number;
  baseDelayMs: number;
  connect: FetchConnectFn;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

// 再試行の既定値（fetchWithRetry と同じ）
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 500;
// setTimeout が扱える最大値。超えると即時に発火するため拒否する
const MAX_TIMEOUT_MS = 2_147_483_647;
// 1試行が使う予算の量
const ATTEMPT_COST = 1;
// 接続先の許可を拒否する理由コード（verified-egress.ts の connectVerifiedTarget が返すもの）。
// 許可の拒否は経路の失敗ではないため、記録せずに止める。dns_failed は許可の拒否ではないので含めない
const ELIGIBILITY_DENIAL_REASONS: ReadonlySet<string> = new Set(["no_eligible_address"]);

/*
{
  "責務": "値が範囲内の整数かを判定する",
  "処理": "整数であり、min 以上 max 以下かを確かめる",
  "引数": "value: 対象の値 / min: 下限 / max: 上限",
  "戻り値": "範囲内の整数なら true",
  "エラー": "投げない"
}
*/
function isIntegerIn(value: unknown, min: number, max: number): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/*
{
  "責務": "文字列に空白または制御文字が含まれるかを判定する",
  "処理": "\\s（空白類）と Unicode の制御文字（Cc：CR・LF・タブ・NUL・DEL・C1 など）のどれかを含めば true とする",
  "引数": "value: 対象の文字列",
  "戻り値": "空白または制御文字を含めば true",
  "エラー": "投げない",
  "補足": "要求行への注入（CR・LF）と、WHATWG URL が黙って除く文字を、正規化の前に拒否するために使う"
}
*/
function hasControlOrSpace(value: string): boolean {
  return /[\s\p{Cc}]/u.test(value);
}

/*
{
  "責務": "入力を検査し、取得に使う設定を組み立てる",
  "処理": "数値を確かめ、パスは空白・制御文字を含まない / 始まりとし、ホストは空白・制御文字と URL の区切り文字を含まないことを確かめる。その後、接続先を normalizeTargetUrl で正規化し、任意の項目に既定値を補う。経路と capability の検査は selectRoute に任せる",
  "引数": "options: fetchAcquisition の入力",
  "戻り値": "FetchContext。入力が不正なら説明の文字列",
  "エラー": "options や target がオブジェクトでなければ TypeError になり得る。呼び出し側が受け止める"
}
*/
function prepareContext(options: AcquisitionFetchOptions): FetchContext | string {
  const { target, journal } = options;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const path = target.path ?? "/";
  if (!isIntegerIn(options.timeoutMs, 1, MAX_TIMEOUT_MS)) return "timeoutMs は1以上の整数が必要です";
  if (!isIntegerIn(maxAttempts, 1, Number.MAX_SAFE_INTEGER)) return "maxAttempts は1以上の整数が必要です";
  if (!isIntegerIn(baseDelayMs, 0, Number.MAX_SAFE_INTEGER)) return "baseDelayMs は0以上の整数が必要です";
  if (!isIntegerIn(target.port, 1, 65535)) return "target.port は1〜65535の整数が必要です";
  // パスは要求行へそのまま入るため、空白や改行を含むと要求の注入になる
  if (typeof path !== "string" || !path.startsWith("/") || hasControlOrSpace(path)) {
    return "target.path は空白と制御文字を含まず、/ で始まる文字列が必要です";
  }
  if (journal !== undefined && (typeof journal.nodeId !== "string" || journal.nodeId === "")) {
    return "journal.nodeId は空でない文字列が必要です";
  }
  // 空白・制御文字は、WHATWG URL が改行などを黙って除いてから別の接続先に化けるため、正規化の前に拒否する
  if (typeof target.host !== "string" || hasControlOrSpace(target.host)) return "target.host に空白や制御文字は使えません";
  // URL の区切り文字を含むホストは、正規化で別の接続先に化けるため拒否する
  if (/[/\\?#@]/.test(target.host)) return "target.host が不正です";

  const authority = isIPv6(target.host) ? `[${target.host}]` : target.host;
  const normalized = normalizeTargetUrl(`https://${authority}:${target.port}/`, { allowedSchemes: ["https"] });
  if (!normalized.ok) return `target.host が不正です: ${normalized.reason}`;

  return {
    target: normalized.target,
    hostHeader: new URL(normalized.target.href).host,
    path,
    source: options,
    maxAttempts,
    baseDelayMs,
    connect: options.connect ?? connectVerifiedTarget,
    sleep: options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    now: options.now ?? Date.now,
  };
}

/*
{
  "責務": "HTTP の交換結果を経路の失敗理由へ写す（設計書 acquisition-route-design.md の 3.2）",
  "処理": "403 と 451 は blocked、それ以外のステータスは http_error、交換の時間切れは timeout、残りは other とする",
  "引数": "exchanged: exchangeHttpGet の結果。接続に失敗した場合は null",
  "戻り値": "AcquisitionFailureReason",
  "エラー": "投げない"
}
*/
function toFailureReason(exchanged: HttpExchangeResult | null): AcquisitionFailureReason {
  if (exchanged === null) return "other";
  if (!exchanged.ok) return exchanged.reason === "timeout" ? "timeout" : "other";
  return exchanged.status === 403 || exchanged.status === 451 ? "blocked" : "http_error";
}

/*
{
  "責務": "選ばれた1経路で、接続と GET を再試行付きで行う",
  "処理": "試行ごとに予算を予約し、接続して GET を送り、終わったら予算を解放する。2xx と 3xx は成功とする。接続先の不許可（ELIGIBILITY_DENIAL_REASONS に含まれる理由）と予算切れは stop とする。それ以外は decideRetry に従って待ってから再試行し、再試行しない場合は route_failed とする。待機中は予算を持たない。decideRetry の待ち時間は 3600000 ミリ秒で上限が掛かっている",
  "引数": "context: 検査済みの設定",
  "戻り値": "Promise<RouteOutcome>",
  "副作用": "接続を開いて閉じる。予算を予約して解放する",
  "エラー": "注入された関数の例外はそのまま伝わる。その場合も予算は解放を試みる。解放の失敗は例外として伝えず、応答の成否を変えない",
  "補足": "予算の解放が失敗しても、成功した応答は success のまま返す（internal_error で潰さないため）。解放の失敗は無視し、予算の残量の不整合は共有予算の側に任せる"
}
*/
async function fetchByRoute(context: FetchContext): Promise<RouteOutcome> {
  const { source, now, maxAttempts, baseDelayMs } = context;
  const { budget, timeoutMs } = source;

  for (let attempt = 1; ; attempt += 1) {
    if (budget !== undefined) {
      const reserved = budget.reserve(ATTEMPT_COST);
      if (!reserved.ok) return { kind: "stop", reason: "budget_exhausted", detail: `予算を予約できません: ${reserved.reason}` };
    }

    // null は接続の失敗を表す
    let exchanged: HttpExchangeResult | null = null;
    try {
      const connected = await context.connect(context.target, source.target.grant ?? {}, {
        ...source.connectOptions,
        timeoutMs,
      });
      if (connected.ok) {
        // socket は exchangeHttpGet が必ず閉じる
        exchanged = await exchangeHttpGet(
          connected.socket,
          { host: context.hostHeader, path: context.path },
          { timeoutMs }
        );
      } else if (ELIGIBILITY_DENIAL_REASONS.has(connected.reason)) {
        // 許可の拒否は経路の失敗ではないため、記録せずに止める
        return { kind: "stop", reason: "destination_denied", detail: connected.detail };
      }
    } finally {
      try {
        budget?.release(ATTEMPT_COST);
      } catch {
        // 解放の失敗は応答の成否に影響させない（成功した応答を internal_error で潰さないため）。予算の残量は共有予算の側に任せる
      }
    }

    if (exchanged?.ok && exchanged.status >= 200 && exchanged.status < 400) {
      const { status, headers, body } = exchanged;
      return { kind: "success", response: { status, headers, body }, attempts: attempt };
    }

    const nowMs = now();
    const decision = decideRetry({
      ...(exchanged?.ok
        ? { status: exchanged.status, retryAfterMs: parseRetryAfter(exchanged.headers["retry-after"], nowMs) }
        : // 要求の不備は何度送っても直らないため、通信の失敗として扱わない
          { networkError: exchanged?.reason !== "invalid_request" }),
      attempt,
      maxAttempts,
      nowMs,
      baseDelayMs,
    });
    if (!decision.retry) return { kind: "route_failed", reason: toFailureReason(exchanged) };
    await context.sleep(decision.delayMs);
  }
}

/*
{
  "責務": "経路の選択・接続・GET・再試行・次の経路への切り替えをまとめ、取得を1回行う",
  "処理": "1) 入力を検査する。2) selectRoute で経路を選び、fetchByRoute で取得する。3) 経路が失敗したら recordFailure で記録し、その経路を候補から外して選び直す。同じ経路は1回の取得で1度だけ選ぶ。4) 成功、候補なし、予算切れ、接続先の不許可のどれかで終える。5) ジャーナルがあれば、開始と終了の2件だけを記録する",
  "引数": "options: AcquisitionFetchOptions",
  "戻り値": "Promise<AcquisitionFetchResult>。成功なら { ok: true, response, route }、失敗なら { ok: false, reason, routeFailures, detail }",
  "副作用": "接続を開いて閉じる。予算を予約して解放する。ジャーナルへ記録する。渡された routes は変更しない",
  "エラー": "例外は投げない。不正な入力は invalid_input、想定外の例外は internal_error で返す",
  "補足": "ジャーナルが記録を拒否しても取得の結果は変えない。3xx は追わずに成功として返す"
}
*/
export async function fetchAcquisition(options: AcquisitionFetchOptions): Promise<AcquisitionFetchResult> {
  let context: FetchContext | string;
  try {
    context = prepareContext(options);
  } catch (error) {
    context = error instanceof Error ? error.message : String(error);
  }
  if (typeof context === "string") {
    return { ok: false, reason: "invalid_input", routeFailures: [], detail: context };
  }

  const { routes, required, journal } = options;
  let state: AcquisitionRouteState = { routes: [], failures: [] };
  let result: AcquisitionFetchResult;
  let attempts = 0;
  try {
    // 入力の検査を兼ねて最初の経路を選ぶ
    let selection = selectRoute(routes, required);
    if (!selection.ok && selection.reason === "invalid_input") {
      return { ok: false, reason: "invalid_input", routeFailures: [], detail: "routes または required が不正です" };
    }
    state = { routes: [...routes], failures: [] };
    const tried = new Set<string>();
    journal?.log.append("started", journal.nodeId);

    for (;;) {
      if (!selection.ok) {
        const detail =
          state.failures.length > 0
            ? "試せる経路が残っていません"
            : `経路がありません（不足: ${selection.reason === "no_route" ? selection.missing.join(", ") : ""}）`;
        result = { ok: false, reason: "no_route", routeFailures: state.failures, detail };
        break;
      }
      const route = selection.route;
      const outcome = await fetchByRoute(context);
      if (outcome.kind === "success") {
        attempts = outcome.attempts;
        result = { ok: true, response: outcome.response, route };
        break;
      }
      if (outcome.kind === "stop") {
        result = { ok: false, reason: outcome.reason, routeFailures: state.failures, detail: outcome.detail };
        break;
      }
      state = recordFailure(state, route, outcome.reason);
      tried.add(route);
      // 試した経路は、この1回の取得の中だけ候補から外す
      selection = selectRoute(
        state.routes.map((r) => (tried.has(r.id) ? { ...r, enabled: false } : r)),
        required
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    result = { ok: false, reason: "internal_error", routeFailures: state.failures, detail };
  }

  try {
    if (journal !== undefined) {
      if (result.ok) {
        // 本文とヘッダは入れず、要約だけを残す
        journal.log.append("completed", journal.nodeId, {
          status: result.response.status,
          attempts,
          routeId: result.route,
          routeFailures: state.failures,
        });
      } else {
        journal.log.append("failed", journal.nodeId);
      }
    }
  } catch {
    // 記録の失敗で取得の結果を変えない
  }
  return result;
}
