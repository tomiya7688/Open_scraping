import * as tls from "node:tls";
import { buildTlsConnectOptions, verifyPeerIdentity, type TlsConnectTarget } from "./tls-peer.js";

/*
{
  "責務": "connectVerifiedTls の追加オプション",
  "フィールド": "timeoutMs(接続タイムアウトms。既定10000), ca(信頼する追加のCA証明書。任意。検証自体は無効化しない)"
}
*/
export interface ConnectVerifiedTlsOptions {
  timeoutMs?: number;
  ca?: string | Buffer | Array<string | Buffer>;
}

/*
{
  "責務": "connectVerifiedTls の結果",
  "フィールド": "ok:true と socket、または ok:false と reason(失敗理由)"
}
*/
export type ConnectVerifiedTlsResult =
  | { ok: true; socket: tls.TLSSocket }
  | { ok: false; reason: string };

/*
{
  "責務": "判定済みIPへ実際にTLS接続し、証明書がホスト名に一致することを確認する",
  "処理": "buildTlsConnectOptions で組み立てたオプションで tls.connect し、secureConnect 後に証明書を verifyPeerIdentity で照合する。不一致・エラー・タイムアウトではsocketを破棄する",
  "引数": "target: 接続先(host, port, resolvedAddress), options: timeoutMs と ca(任意)",
  "戻り値": "Promise<ConnectVerifiedTlsResult>",
  "副作用": "resolvedAddress への TCP/TLS 接続。成功時のsocketは呼び出し側が閉じる。DNS解決はしない",
  "エラー": "例外は投げず、組み立て失敗・接続エラー・タイムアウト・照合不一致を ok:false と reason で返す"
}
*/
export function connectVerifiedTls(
  target: TlsConnectTarget,
  options: ConnectVerifiedTlsOptions = {}
): Promise<ConnectVerifiedTlsResult> {
  const built = buildTlsConnectOptions(target);
  if (!built.ok) return Promise.resolve({ ok: false, reason: built.detail });
  const timeoutMs = options.timeoutMs ?? 10000;
  const connectOptions: tls.ConnectionOptions = { ...built.options };
  if (options.ca !== undefined) connectOptions.ca = options.ca;
  const host = target.host.trim();

  return new Promise((resolve) => {
    let settled = false;
    // 一度だけ結果を確定する。失敗時はsocketを破棄する
    const finish = (result: ConnectVerifiedTlsResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener("error", onError);
      if (!result.ok) socket.destroy();
      else socket.on("error", () => {});
      resolve(result);
    };
    const onError = (e: Error): void => finish({ ok: false, reason: e.message });
    const socket = tls.connect(connectOptions);
    const timer = setTimeout(
      () => finish({ ok: false, reason: `接続がタイムアウトしました(${timeoutMs}ms)` }),
      timeoutMs
    );
    socket.once("error", onError);
    socket.once("secureConnect", () => {
      const verified = verifyPeerIdentity(host, socket.getPeerCertificate());
      if (verified.ok) finish({ ok: true, socket });
      else finish({ ok: false, reason: verified.reason });
    });
  });
}
