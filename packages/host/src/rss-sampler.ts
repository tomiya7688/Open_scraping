import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";

/*
{
  "責務": "指定 pid の常駐メモリ(RSS)をバイト単位で取得する",
  "処理": "pid を検証し、Linux は /proc/<pid>/status の VmRSS(kB)、Windows は powershell の WorkingSet64 を読む。それ以外の OS や失敗時は null を返す",
  "引数": "pid: 対象プロセスID（正の整数のみ有効）, timeoutMs: Windows の外部コマンドのタイムアウト(ms)、既定 3000",
  "戻り値": "RSS のバイト数（正の安全な整数）または null。例外は投げない"
}
*/
export async function sampleProcessRss(pid: number, timeoutMs = 3000): Promise<number | null> {
  // pid は正の安全な整数だけを受け付ける（NaN・小数・0・負数は除外）
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return null;
  }
  try {
    if (process.platform === "linux") {
      return await sampleLinuxRss(pid);
    }
    if (process.platform === "win32") {
      return await sampleWindowsRss(pid, timeoutMs);
    }
    return null;
  } catch {
    // 想定外の失敗も呼び出し側へ例外として伝播させない
    return null;
  }
}

/*
{
  "責務": "Linux の /proc/<pid>/status から VmRSS を読み、バイトに直す",
  "処理": "status ファイルを読み、VmRSS 行の kB 値を数値として検証して 1024 倍する",
  "引数": "pid: 正の整数に検証済みのプロセスID",
  "戻り値": "RSS のバイト数、または読めない・形式不正の場合 null"
}
*/
async function sampleLinuxRss(pid: number): Promise<number | null> {
  const text = await readFile(`/proc/${pid}/status`, "utf8");
  // VmRSS 行の kB 値だけを数字として取り出す
  const match = /^VmRSS:\s+(\d+)\s+kB\s*$/m.exec(text);
  if (match === null || match[1] === undefined) {
    return null;
  }
  const kb = Number(match[1]);
  if (!Number.isSafeInteger(kb) || kb < 0) {
    return null;
  }
  return kb * 1024;
}

/*
{
  "責務": "Windows の Get-Process から WorkingSet64 を取得する",
  "処理": "固定のスクリプトに pid を引数配列として渡して powershell を起動し、標準出力を整数として検証する。シェル文字列は組み立てない",
  "引数": "pid: 正の整数に検証済みのプロセスID, timeoutMs: 実行タイムアウト(ms)",
  "戻り値": "WorkingSet64 のバイト数、失敗・タイムアウト・形式不正の場合 null"
}
*/
function sampleWindowsRss(pid: number, timeoutMs: number): Promise<number | null> {
  // pid は数値として埋め込み済みの値のみを引数配列で渡す（文字列連結でシェルを組み立てない）
  const script = "& { (Get-Process -Id $args[0] -ErrorAction Stop).WorkingSet64 }";
  return new Promise((resolve) => {
    execFile(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", script, String(pid)],
      { timeout: timeoutMs, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        // 外部コマンドの出力は数字だけであることを確認してから使う
        const text = String(stdout).trim();
        if (!/^\d+$/.test(text)) {
          resolve(null);
          return;
        }
        const bytes = Number(text);
        resolve(Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null);
      }
    );
  });
}
