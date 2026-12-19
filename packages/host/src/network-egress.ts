import { lookup as dnsLookup } from "node:dns/promises";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { filterEligibleAddresses, type NormalizedTarget } from "./network-policy.js";

/*
{
  "責務": "名前解決関数の型（dns.promises.lookup の all:true 形式）",
  "補足": "テストで差し替え可能にするために公開する"
}
*/
export type LookupFn = (
  hostname: string,
  options: { all: true; verbatim: true }
) => Promise<Array<{ address: string; family: number }>>;

/*
{
  "責務": "resolveEligibleAddresses の結果",
  "フィールド": "ok, addresses(許可された候補・解決順) または reason(理由コード)と detail"
}
*/
export type ResolveResult =
  | { ok: true; addresses: string[] }
  | { ok: false; reason: "dns_failed" | "no_eligible_address"; detail: string };

/*
{
  "責務": "DNSで全アドレスを取得し、許可されたものだけを返す（設計書2.1 手順4・5）",
  "処理": "lookup(all, verbatim) を1回だけ呼び、filterEligibleAddresses で絞る。0件なら拒否し、不許可を選び直さない",
  "引数": "target: 正規化済み接続先, grant: { allowedCidrs? }, options.lookup: 注入用の解決関数",
  "戻り値": "{ ok:true, addresses } または { ok:false, reason, detail }。例外は投げない"
}
*/
export async function resolveEligibleAddresses(
  target: NormalizedTarget,
  grant: { allowedCidrs?: string[] } = {},
  options: { lookup?: LookupFn } = {}
): Promise<ResolveResult> {
  const lookup = options.lookup ?? (dnsLookup as unknown as LookupFn);
  // IPv6リテラルの角括弧は解決前に外す
  const host = target.hostname.replace(/^\[|\]$/g, "");
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch (error) {
    return { ok: false, reason: "dns_failed", detail: error instanceof Error ? error.message : String(error) };
  }
  const { eligible } = filterEligibleAddresses(
    records.map((r) => r.address),
    grant
  );
  if (eligible.length === 0) {
    return { ok: false, reason: "no_eligible_address", detail: `許可されたアドレスがありません(候補${records.length}件)` };
  }
  return { ok: true, addresses: eligible };
}

/*
{
  "責務": "接続実体の検証関数の型",
  "戻り値": "一致すれば true"
}
*/
export type VerifyRemoteFn = (socket: Socket, expectedAddress: string) => boolean;

/*
{
  "責務": "既定の接続実体検証。socket.remoteAddress が期待アドレスと一致するか確認する",
  "処理": "IPv4-mapped 表記（::ffff:a.b.c.d）は IPv4 として比較する",
  "引数": "socket: 接続済みソケット, expectedAddress: 判定済みIP",
  "戻り値": "一致すれば true"
}
*/
export function defaultVerifyRemote(socket: Socket, expectedAddress: string): boolean {
  const normalize = (a: string | undefined): string => (a ?? "").toLowerCase().replace(/^::ffff:/, "");
  return normalize(socket.remoteAddress) === normalize(expectedAddress);
}

/*
{
  "責務": "connectPinned / connectTarget のオプション",
  "フィールド": "timeoutMs(既定10000), verifyRemote(検証関数の注入), tlsOptions(TLS追加設定。検証は無効化しない)"
}
*/
export interface ConnectOptions {
  timeoutMs?: number;
  verifyRemote?: VerifyRemoteFn;
  tlsOptions?: { ca?: string | Buffer | Array<string | Buffer> };
}

/*
{
  "責務": "接続結果",
  "フィールド": "ok, socket(成功時) / reason と detail(失敗時)"
}
*/
export type ConnectResult =
  | { ok: true; socket: Socket; address: string }
  | { ok: false; reason: "connect_failed" | "remote_mismatch"; detail: string };

/*
{
  "責務": "解決済みIPへ固定接続する（設計書2.1 手順6）",
  "処理": "host ではなく address を直接指定してDNSを再実行させない。TLSは servername に論理ホスト名を渡し証明書検証を有効のまま行う。確立後に remoteAddress を検証し、不一致なら破棄して失敗を返す",
  "引数": "target: 正規化済み接続先, address: 判定済みIP, options: ConnectOptions",
  "戻り値": "{ ok:true, socket, address } または { ok:false, reason, detail }。例外は投げない"
}
*/
export function connectPinned(
  target: NormalizedTarget,
  address: string,
  options: ConnectOptions = {}
): Promise<ConnectResult> {
  const verify = options.verifyRemote ?? defaultVerifyRemote;
  const timeoutMs = options.timeoutMs ?? 10000;
  return new Promise<ConnectResult>((resolve) => {
    let settled = false;
    let socket: Socket;
    const finish = (result: ConnectResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!result.ok) socket?.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "connect_failed", detail: "timeout" }), timeoutMs);
    const onReady = (): void => {
      let matched = false;
      try {
        matched = verify(socket, address);
      } catch {
        matched = false;
      }
      if (!matched) {
        finish({ ok: false, reason: "remote_mismatch", detail: `接続実体が判定済みアドレスと一致しません(期待 ${address}, 実際 ${socket.remoteAddress ?? "不明"})` });
        return;
      }
      socket.removeListener("error", onError);
      socket.on("error", () => undefined);
      finish({ ok: true, socket, address });
    };
    const onError = (error: Error): void => finish({ ok: false, reason: "connect_failed", detail: error.message });
    try {
      const isTls = target.scheme === "https" || target.scheme === "wss";
      const host = target.hostname.replace(/^\[|\]$/g, "");
      socket = isTls
        ? (tlsConnect({ host: address, port: target.port, servername: host, ...(options.tlsOptions ?? {}) }, onReady) as unknown as Socket)
        : netConnect({ host: address, port: target.port }, onReady);
      socket.once("error", onError);
    } catch (error) {
      finish({ ok: false, reason: "connect_failed", detail: error instanceof Error ? error.message : String(error) });
    }
  });
}

/*
{
  "責務": "connectTarget の結果",
  "フィールド": "接続成功なら ConnectResult(ok:true)、失敗なら reason と各候補の失敗理由 failures"
}
*/
export type ConnectTargetResult =
  | { ok: true; socket: Socket; address: string }
  | { ok: false; reason: string; detail: string; failures: Array<{ address: string; reason: string; detail: string }> };

/*
{
  "責務": "解決・許可判定・固定接続を組み合わせて接続する",
  "処理": "resolveEligibleAddresses の候補を順に connectPinned で試し、最初の成功を返す。失敗を不許可アドレスで埋め合わせない",
  "引数": "target: 正規化済み接続先, grant: { allowedCidrs? }, options: ConnectOptions と lookup",
  "戻り値": "成功なら socket と address、全失敗なら failures 付きの失敗。例外は投げない"
}
*/
export async function connectTarget(
  target: NormalizedTarget,
  grant: { allowedCidrs?: string[] } = {},
  options: ConnectOptions & { lookup?: LookupFn } = {}
): Promise<ConnectTargetResult> {
  const resolved = await resolveEligibleAddresses(target, grant, options.lookup ? { lookup: options.lookup } : {});
  if (!resolved.ok) return { ok: false, reason: resolved.reason, detail: resolved.detail, failures: [] };
  const failures: Array<{ address: string; reason: string; detail: string }> = [];
  for (const address of resolved.addresses) {
    const result = await connectPinned(target, address, options);
    if (result.ok) return result;
    failures.push({ address, reason: result.reason, detail: result.detail });
  }
  return { ok: false, reason: "all_candidates_failed", detail: failures.map((f) => `${f.address}: ${f.detail}`).join("; "), failures };
}
