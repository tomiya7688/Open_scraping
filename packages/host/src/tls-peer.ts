import { isIP } from "node:net";
import * as tls from "node:tls";

/*
{
  "責務": "TLS接続先の指定（判定済みのIPを含む）",
  "フィールド": "host(ホスト名またはIP), port(1〜65535), resolvedAddress(判定済みのIPアドレス)"
}
*/
export interface TlsConnectTarget {
  host: string;
  port: number;
  resolvedAddress: string;
}

/*
{
  "責務": "tls.connect に渡すオプション",
  "フィールド": "host(接続先の判定済みIP), port, servername(SNI。IPホストでは無し), rejectUnauthorized(常にtrue), checkServerIdentity(ホスト名照合関数)"
}
*/
export interface TlsConnectOptions {
  host: string;
  port: number;
  servername?: string;
  rejectUnauthorized: true;
  checkServerIdentity: (hostname: string, cert: tls.PeerCertificate) => Error | undefined;
}

/*
{
  "責務": "buildTlsConnectOptions の結果",
  "フィールド": "ok, options または reason(invalid_host/invalid_port/invalid_address), detail"
}
*/
export type TlsConnectBuild =
  | { ok: true; options: TlsConnectOptions }
  | { ok: false; reason: "invalid_host" | "invalid_port" | "invalid_address"; detail: string };

/*
{
  "責務": "verifyPeerIdentity の結果",
  "フィールド": "ok, または reason(Nodeのエラーメッセージ)"
}
*/
export type PeerIdentityResult = { ok: true } | { ok: false; reason: string };

/*
{
  "責務": "TLS接続オプションを組み立てる（接続もDNS解決も行わない純粋関数）",
  "処理": "入力を検査し、SNIにホスト名を入れ、ホスト名照合を元のホスト名で行う関数を設定し、検証は常に有効にする。ホストがIPならSNIは設定しない",
  "引数": "target: 接続先（host, port, resolvedAddress）",
  "戻り値": "TlsConnectBuild",
  "副作用": "なし",
  "エラー": "空のホスト・範囲外のport・不正なIPは例外ではなく ok:false で返す"
}
*/
export function buildTlsConnectOptions(target: TlsConnectTarget): TlsConnectBuild {
  const host = typeof target?.host === "string" ? target.host.trim() : "";
  if (host === "") return { ok: false, reason: "invalid_host", detail: "ホストが空です" };
  if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535) {
    return { ok: false, reason: "invalid_port", detail: "portは1〜65535の整数にしてください" };
  }
  if (typeof target.resolvedAddress !== "string" || isIP(target.resolvedAddress) === 0) {
    return { ok: false, reason: "invalid_address", detail: "resolvedAddressがIPアドレスではありません" };
  }
  const options: TlsConnectOptions = {
    host: target.resolvedAddress,
    port: target.port,
    rejectUnauthorized: true,
    // 照合は常に元のホスト名で行う（接続先IPではない）
    checkServerIdentity: (_hostname, cert) => tls.checkServerIdentity(host, cert),
  };
  // IPアドレスのホストにはSNIを設定しない（Nodeの仕様）
  if (isIP(host) === 0) options.servername = host;
  return { ok: true, options };
}

/*
{
  "責務": "サーバー証明書がホスト名に一致するか確認する",
  "処理": "tls.checkServerIdentity を呼び、エラーがあれば理由として返す",
  "引数": "host: 期待するホスト名, peerCertificate: 呼び出し側から渡された証明書オブジェクト",
  "戻り値": "PeerIdentityResult",
  "副作用": "なし",
  "エラー": "不一致は ok:false とNodeのエラーメッセージ。例外は握りつぶさず reason に入れる"
}
*/
export function verifyPeerIdentity(host: string, peerCertificate: tls.PeerCertificate): PeerIdentityResult {
  try {
    const err = tls.checkServerIdentity(host, peerCertificate);
    return err === undefined ? { ok: true } : { ok: false, reason: err.message };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
