import { findAllowance, type DestinationAllowance } from "./destination-allowance.js";
import { normalizeTargetUrl } from "./network-policy.js";

/*
{
  "責務": "authorizeRedirectHop の入力",
  "フィールド": "from: 現在のURL, location: Locationヘッダ値(相対可), hopIndex: 実施済みhop数, maxHops: 上限(既定5), deadlineMs/nowMs: 期限と現在時刻, grantedOrigins: 許可origin一覧, visited: 既出URL一覧, credentialScope: 資格情報の適用範囲(origin と pathPrefix), allowances: 任意。期限付き許可の追加ソース(未指定なら従来どおり)"
}
*/
export interface RedirectHopInput {
  from: string;
  location: string;
  hopIndex: number;
  maxHops?: number;
  deadlineMs: number;
  nowMs: number;
  grantedOrigins: string[];
  visited: string[];
  credentialScope?: { origin: string; pathPrefix: string };
  allowances?: DestinationAllowance[];
}

/*
{
  "責務": "authorizeRedirectHop の結果",
  "フィールド": "成功時 next(次のURL) と dropCredentials, 失敗時 reason"
}
*/
export type RedirectHopResult =
  | { ok: true; next: string; dropCredentials: boolean }
  | { ok: false; reason: string };

/*
{
  "責務": "リダイレクトの1 hop を再認可する純粋関数（通信しない）",
  "処理": "上限、期限、Location解決と正規化、許可origin(または任意の期限付き許可)、ループの順に検査し、credentialScope があれば origin 完全一致かつ pathPrefix 前方一致のときだけ資格情報を保持する",
  "引数": "input: RedirectHopInput",
  "戻り値": "{ ok:true, next, dropCredentials } または { ok:false, reason }。例外は投げない"
}
*/
export function authorizeRedirectHop(input: RedirectHopInput): RedirectHopResult {
  const maxHops = input.maxHops ?? 5;
  if (input.hopIndex >= maxHops) return { ok: false, reason: "redirect_limit" };
  if (input.nowMs >= input.deadlineMs) return { ok: false, reason: "deadline_exceeded" };
  // Locationを現在のURL基準で解決する（解決できなければ不正URL）
  let resolved: URL;
  try {
    resolved = new URL(input.location, input.from);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  const normalized = normalizeTargetUrl(resolved.href);
  if (!normalized.ok) return { ok: false, reason: normalized.reason };
  const next = new URL(normalized.target.href);
  // 許可origin、または期限内の接続先許可(ホスト・ポート・スキーム一致)のどちらかで通す
  const port = next.port !== "" ? Number(next.port) : next.protocol === "https:" ? 443 : 80;
  const allowed =
    input.grantedOrigins.includes(next.origin) ||
    (input.allowances !== undefined &&
      findAllowance(input.allowances, next.hostname, port, next.protocol.replace(":", ""), input.nowMs) !== null);
  if (!allowed) return { ok: false, reason: "origin_not_granted" };
  if (input.visited.includes(next.href)) return { ok: false, reason: "redirect_loop" };
  const scope = input.credentialScope;
  const keep = scope !== undefined && next.origin === scope.origin && next.pathname.startsWith(scope.pathPrefix);
  return { ok: true, next: next.href, dropCredentials: scope !== undefined && !keep };
}
