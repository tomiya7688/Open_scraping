import type { Socket } from "node:net";

/*
{
  "責務": "exchangeHttpGet が返す失敗理由の種類",
  "値": "invalid_request(request が不正), header_too_large(ヘッダが maxHeaderBytes 超過), body_too_large(本文が maxBodyBytes 超過), malformed_response(ステータス行・ヘッダ・chunk が不正), timeout(timeoutMs 超過), socket_error(接続の切断やエラー)"
}
*/
export type HttpExchangeFailureReason =
  | "invalid_request"
  | "header_too_large"
  | "body_too_large"
  | "malformed_response"
  | "timeout"
  | "socket_error";

/*
{
  "責務": "exchangeHttpGet の結果",
  "フィールド": "成功時は ok:true, status(3桁のステータス), headers(小文字のキー、同名は後勝ち), body(本文のBuffer)。失敗時は ok:false, reason(HttpExchangeFailureReason), detail(人が読む説明)"
}
*/
export type HttpExchangeResult =
  | { ok: true; status: number; headers: Record<string, string>; body: Buffer }
  | { ok: false; reason: HttpExchangeFailureReason; detail: string };

/*
{
  "責務": "exchangeHttpGet に渡す GET 要求",
  "フィールド": "host(Hostヘッダの値、必須), path(省略時 \"/\"、先頭は /), headers(任意の追加ヘッダ。Host と Connection は無視する)"
}
*/
export type HttpGetRequest = {
  host: string;
  path?: string;
  headers?: Record<string, string>;
};

/*
{
  "責務": "exchangeHttpGet の上限値",
  "フィールド": "maxHeaderBytes(既定 65536), maxBodyBytes(既定 10485760), timeoutMs(既定 15000)。いずれも 0 以上の整数でなければ RangeError"
}
*/
export type HttpExchangeOptions = {
  maxHeaderBytes?: number;
  maxBodyBytes?: number;
  timeoutMs?: number;
};

// 既定の上限値
const DEFAULT_MAX_HEADER_BYTES = 65536;
const DEFAULT_MAX_BODY_BYTES = 10 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15000;
// chunk の大きさ行を読むときの上限（不正な長い行で無限に待たないため）
const MAX_CHUNK_LINE_BYTES = 1024;

// ヘッダ名（RFC 9110 の token）
const TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// Host の値（空白や制御文字を含まない ASCII）
const HOST_RE = /^[\x21-\x7e]+$/;
// パス（先頭 / で、空白や制御文字や非 ASCII を含まない）
const PATH_RE = /^\/[\x21-\x7e]*$/;
// ヘッダ値（タブと印字可能な ASCII のみ。CR と LF は含まれない）
const HEADER_VALUE_RE = /^[\t\x20-\x7e]*$/;
// ステータス行（HTTP/1.0 か 1.1。ステータスは3桁の数字）
const STATUS_LINE_RE = /^HTTP\/1\.[01] (\d{3})(?: .*)?$/;
// 10進の Content-Length
const CONTENT_LENGTH_RE = /^\d+$/;
// chunk の大きさ行（16進の数字と、任意の ;拡張）
const CHUNK_SIZE_RE = /^([0-9A-Fa-f]+)(?:;.*)?$/;

/*
{
  "責務": "上限値オプションを既定値で補い、数値として妥当か検査する",
  "処理": "undefined は既定値にする。それ以外は 0 以上の整数であることを確かめる",
  "引数": "options: HttpExchangeOptions（利用者が渡した値）",
  "戻り値": "{ maxHeaderBytes, maxBodyBytes, timeoutMs } の確定値",
  "副作用": "なし",
  "エラー": "負の数または整数でない値があれば RangeError を投げる"
}
*/
function resolveLimits(options: HttpExchangeOptions): {
  maxHeaderBytes: number;
  maxBodyBytes: number;
  timeoutMs: number;
} {
  const pick = (value: unknown, fallback: number, name: string): number => {
    if (value === undefined) return fallback;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new RangeError(`${name} は 0 以上の整数である必要があります`);
    }
    return value;
  };
  return {
    maxHeaderBytes: pick(options.maxHeaderBytes, DEFAULT_MAX_HEADER_BYTES, "maxHeaderBytes"),
    maxBodyBytes: pick(options.maxBodyBytes, DEFAULT_MAX_BODY_BYTES, "maxBodyBytes"),
    timeoutMs: pick(options.timeoutMs, DEFAULT_TIMEOUT_MS, "timeoutMs"),
  };
}

/*
{
  "責務": "GET 要求の送信文字列を組み立てる。ヘッダ注入を防ぐ検査もここで行う",
  "処理": "request の型・host・path・headers を検査する。Host と Connection は利用者の指定を無視して固定する。問題があれば error を返す",
  "引数": "request: HttpGetRequest（利用者が渡した値。型が不正な場合もある）",
  "戻り値": "成功なら { text }（HTTP/1.1 の要求文字列）、失敗なら { error }（説明）",
  "副作用": "なし",
  "エラー": "例外は投げない。path が文字列でない・先頭が / でない場合の TypeError は呼び出し側で投げる"
}
*/
function buildRequestText(request: HttpGetRequest): { text: string } | { error: string } {
  if (typeof request !== "object" || request === null) {
    return { error: "request はオブジェクトである必要があります" };
  }
  if (typeof request.host !== "string" || !HOST_RE.test(request.host)) {
    return { error: "host は空でない ASCII 文字列である必要があります（空白・改行を含めない）" };
  }
  const path = request.path ?? "/";
  if (!PATH_RE.test(path)) {
    return { error: "path に空白・制御文字・非 ASCII を含めることはできません" };
  }

  let text = `GET ${path} HTTP/1.1\r\nHost: ${request.host}\r\nConnection: close\r\n`;
  const extra = request.headers ?? {};
  if (typeof extra !== "object" || extra === null) {
    return { error: "headers はオブジェクトである必要があります" };
  }
  for (const name of Object.keys(extra)) {
    const value = extra[name];
    // Host と Connection は呼び出し側から上書きさせない（固定値を使う）
    const lower = name.toLowerCase();
    if (lower === "host" || lower === "connection") continue;
    if (!TOKEN_RE.test(name)) {
      return { error: `ヘッダ名が不正です: ${JSON.stringify(name)}` };
    }
    if (typeof value !== "string" || !HEADER_VALUE_RE.test(value)) {
      return { error: `ヘッダ値が不正です（CR・LF・非 ASCII は使えません）: ${name}` };
    }
    text += `${name}: ${value}\r\n`;
  }
  text += "\r\n";
  return { text };
}

/*
{
  "責務": "応答のステータス行とヘッダを解析する",
  "処理": "1行目をステータス行として検査する。以降の行をヘッダとして名前と値に分け、名前は小文字にする。同名は後勝ち。Content-Length が複数あって値が違う場合は不正とする",
  "引数": "text: ヘッダ部分の文字列（終端の空行は含まない。latin1 で復号済み）",
  "戻り値": "成功なら { ok:true, status, headers(Map), contentLength(数値 or undefined) }、失敗なら { ok:false, detail }",
  "副作用": "なし",
  "エラー": "例外は投げない。不正は ok:false で返す"
}
*/
function parseHead(text: string):
  | { ok: true; status: number; headers: Map<string, string>; contentLength: number | undefined }
  | { ok: false; detail: string } {
  const lines = text.split("\r\n");
  const statusMatch = STATUS_LINE_RE.exec(lines[0] ?? "");
  if (!statusMatch) {
    return { ok: false, detail: "ステータス行が不正です" };
  }
  const status = Number(statusMatch[1]);

  const headers = new Map<string, string>();
  const contentLengths: string[] = [];
  for (const line of lines.slice(1)) {
    // 行頭の空白は折り返し行（obs-fold）なので拒否する
    if (/^[ \t]/.test(line)) {
      return { ok: false, detail: "折り返しヘッダは受け付けません" };
    }
    const colon = line.indexOf(":");
    if (colon <= 0) {
      return { ok: false, detail: "ヘッダ行に : がありません" };
    }
    const name = line.slice(0, colon);
    if (!TOKEN_RE.test(name)) {
      return { ok: false, detail: "ヘッダ名が不正です" };
    }
    const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, "");
    const lower = name.toLowerCase();
    headers.set(lower, value);
    if (lower === "content-length") contentLengths.push(value);
  }

  // Content-Length は全て同じ正の10進数字でなければならない（矛盾は不正）
  let contentLength: number | undefined;
  if (contentLengths.length > 0) {
    const first = contentLengths[0] ?? "";
    if (!CONTENT_LENGTH_RE.test(first) || contentLengths.some((v) => v !== first)) {
      return { ok: false, detail: "Content-Length が不正、または複数の値が矛盾しています" };
    }
    contentLength = Number(first);
  }
  return { ok: true, status, headers, contentLength };
}

/*
{
  "責務": "Transfer-Encoding の値が chunked で終わるかを判定する",
  "処理": "カンマ区切りの最後の符号化が chunked（大文字小文字を無視）かを見る",
  "引数": "value: Transfer-Encoding ヘッダの値",
  "戻り値": "chunked なら true",
  "副作用": "なし",
  "エラー": "なし"
}
*/
function isChunked(value: string): boolean {
  const codings = value.split(",").map((s) => s.trim().toLowerCase());
  return codings[codings.length - 1] === "chunked";
}

/*
{
  "責務": "既に接続済みの socket に HTTP/1.1 の GET を送り、応答を読んで結果を返す",
  "処理": "1) 上限値と path を検査する。2) 要求文字列を組み立てて送る（Connection: close 固定）。3) ステータス行とヘッダを読み、maxHeaderBytes を超えたら失敗する。4) 本文を chunked・Content-Length・接続終了の順で読む。maxBodyBytes を超える時点で読むのをやめて失敗する。5) timeoutMs の全体期限を設ける。6) 成功・失敗のどちらでも socket を閉じる",
  "引数": "socket: 既に接続済みの Socket（TLSSocket でも平文の Socket でもよい）。request: HttpGetRequest（host 必須、path 省略時 \"/\"、headers 任意）。options: HttpExchangeOptions（maxHeaderBytes 既定 65536、maxBodyBytes 既定 10MiB、timeoutMs 既定 15000）",
  "戻り値": "Promise<HttpExchangeResult>。成功なら { ok:true, status, headers, body }、失敗なら { ok:false, reason, detail }",
  "副作用": "socket に書き込み、読み取る。処理の終わりに socket.destroy() で閉じる。リダイレクトや再試行は行わない",
  "エラー": "request が不正・接続エラー・上限超過・タイムアウトはいずれも ok:false で返す。options の数値が負または整数でない時は RangeError、path が文字列でない・先頭が / でない時は TypeError を返す（Promise が reject される）。その場合も socket は閉じる"
}
*/
export async function exchangeHttpGet(
  socket: Socket,
  request: HttpGetRequest,
  options: HttpExchangeOptions = {}
): Promise<HttpExchangeResult> {
  let limits: { maxHeaderBytes: number; maxBodyBytes: number; timeoutMs: number };
  try {
    limits = resolveLimits(options ?? {});
    const path = typeof request === "object" && request !== null ? request.path : undefined;
    if (path !== undefined && (typeof path !== "string" || !path.startsWith("/"))) {
      throw new TypeError("path は / で始まる文字列である必要があります");
    }
  } catch (error) {
    // 引数が不正でも、渡された socket は閉じる
    socket.destroy();
    throw error;
  }

  const built = buildRequestText(request);
  if ("error" in built) {
    socket.destroy();
    return { ok: false, reason: "invalid_request", detail: built.error };
  }
  return runExchange(socket, built.text, limits);
}

/*
{
  "責務": "要求を送り、応答を受信イベントで読み進める本体",
  "処理": "socket のイベントで受信データを buf に溜め、ヘッダ・本文の状態機械を進める。完了・失敗・タイムアウトのどれかで一度だけ結果を返し、socket を閉じる",
  "引数": "socket: 接続済み Socket。requestText: 送信する要求文字列。limits: 確定済みの上限値",
  "戻り値": "Promise<HttpExchangeResult>（一度だけ resolve される）",
  "副作用": "socket にリスナーを付け、書き込み、最後に destroy する。タイマーを1つ使い、終わりに解除する",
  "エラー": "失敗は ok:false の結果で返す。error イベントは握りつぶさず socket_error として返す"
}
*/
function runExchange(
  socket: Socket,
  requestText: string,
  limits: { maxHeaderBytes: number; maxBodyBytes: number; timeoutMs: number }
): Promise<HttpExchangeResult> {
  return new Promise<HttpExchangeResult>((resolve) => {
    const { maxHeaderBytes, maxBodyBytes, timeoutMs } = limits;
    let settled = false;
    // 未処理の受信データ（解析済みの分は取り除く）
    let buf: Buffer = Buffer.alloc(0);
    let head: { status: number; headers: Map<string, string> } | null = null;
    let mode: "length" | "chunked" | "close" = "close";
    // length: 残りの本文バイト数。chunked: 現在の chunk の残り（-1 は大きさ行待ち、-2 は chunk 末尾の CRLF 待ち、-3 は trailer 待ち）
    let remaining = 0;
    const bodyParts: Buffer[] = [];
    let bodyBytes = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // 結果を一度だけ返し、タイマーを解除して socket を閉じる
    const finish = (result: HttpExchangeResult): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const fail = (reason: HttpExchangeFailureReason, detail: string): void => {
      finish({ ok: false, reason, detail });
    };
    const finishOk = (): void => {
      if (head === null) return fail("malformed_response", "ヘッダがありません");
      finish({
        ok: true,
        status: head.status,
        headers: Object.fromEntries(head.headers),
        body: Buffer.concat(bodyParts),
      });
    };

    // 本文の chunked 部分を、buf の続きから進める
    const consumeChunked = (): void => {
      for (;;) {
        if (settled) return;
        if (remaining === -1) {
          // 大きさ行（"16進数[;拡張]CRLF"）
          const idx = buf.indexOf("\r\n");
          if (idx < 0) {
            if (buf.length > MAX_CHUNK_LINE_BYTES) return fail("malformed_response", "chunk の大きさ行が長すぎます");
            return;
          }
          const match = CHUNK_SIZE_RE.exec(buf.subarray(0, idx).toString("latin1"));
          if (!match) return fail("malformed_response", "chunk の大きさ行が不正です");
          const size = parseInt(match[1] ?? "", 16);
          buf = buf.subarray(idx + 2);
          if (size === 0) {
            remaining = -3;
            continue;
          }
          // 本文の合計が上限を超えるなら、データを読まずに失敗する
          if (bodyBytes + size > maxBodyBytes) return fail("body_too_large", "本文が maxBodyBytes を超えました");
          remaining = size;
          continue;
        }
        if (remaining === -3) {
          // 最後の chunk の後の trailer。空なら CRLF だけ、あれば空行まで読む
          if (buf.length >= 2 && buf[0] === 0x0d && buf[1] === 0x0a) {
            buf = buf.subarray(2);
            return finishOk();
          }
          const idx = buf.indexOf("\r\n\r\n");
          if (idx < 0) {
            if (buf.length > maxHeaderBytes) return fail("malformed_response", "trailer が長すぎます");
            return;
          }
          buf = buf.subarray(idx + 4);
          return finishOk();
        }
        if (remaining === -2) {
          // chunk のデータ末尾の CRLF
          if (buf.length < 2) return;
          if (buf[0] !== 0x0d || buf[1] !== 0x0a) return fail("malformed_response", "chunk の末尾に CRLF がありません");
          buf = buf.subarray(2);
          remaining = -1;
          continue;
        }
        // remaining > 0: chunk のデータ
        if (buf.length === 0) return;
        const take = Math.min(buf.length, remaining);
        bodyParts.push(buf.subarray(0, take));
        bodyBytes += take;
        buf = buf.subarray(take);
        remaining -= take;
        if (remaining > 0) return;
        remaining = -2;
      }
    };

    // 受信済みの buf を、状態に応じて解析する
    const processBuffer = (): void => {
      if (head === null) {
        // ヘッダ終端（空行）を探す
        const idx = buf.indexOf("\r\n\r\n");
        if (idx < 0) {
          if (buf.length > maxHeaderBytes) return fail("header_too_large", "ヘッダが maxHeaderBytes を超えました");
          return;
        }
        if (idx + 4 > maxHeaderBytes) return fail("header_too_large", "ヘッダが maxHeaderBytes を超えました");
        const parsed = parseHead(buf.subarray(0, idx).toString("latin1"));
        if (!parsed.ok) return fail("malformed_response", parsed.detail);
        head = { status: parsed.status, headers: parsed.headers };
        buf = buf.subarray(idx + 4);

        const te = parsed.headers.get("transfer-encoding");
        if (te !== undefined && isChunked(te)) {
          mode = "chunked";
          remaining = -1;
        } else if (parsed.contentLength !== undefined) {
          // 上限を超える本文は、読み始める前に失敗する
          if (parsed.contentLength > maxBodyBytes) {
            return fail("body_too_large", "本文が maxBodyBytes を超えました");
          }
          mode = "length";
          remaining = parsed.contentLength;
          if (remaining === 0) return finishOk();
        } else {
          mode = "close";
        }
      }

      if (mode === "length") {
        if (buf.length === 0) return;
        const take = Math.min(buf.length, remaining);
        bodyParts.push(buf.subarray(0, take));
        bodyBytes += take;
        buf = buf.subarray(take);
        remaining -= take;
        if (remaining === 0) finishOk();
        return;
      }
      if (mode === "chunked") {
        consumeChunked();
        return;
      }
      // 接続が閉じるまで読む。上限を超えるデータは保存しない
      if (bodyBytes + buf.length > maxBodyBytes) return fail("body_too_large", "本文が maxBodyBytes を超えました");
      if (buf.length > 0) {
        bodyParts.push(buf);
        bodyBytes += buf.length;
      }
      buf = Buffer.alloc(0);
    };

    socket.on("data", (chunk: Buffer) => {
      if (settled) return;
      buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
      processBuffer();
    });

    // 相手が接続を閉じた。接続が閉じるまで読む形式なら成功、それ以外は途中切断
    const onEnd = (): void => {
      if (settled) return;
      if (head !== null && mode === "close") return finishOk();
      if (head === null) return fail("socket_error", "応答ヘッダの途中で接続が閉じられました");
      return fail("socket_error", "本文の途中で接続が閉じられました");
    };
    socket.on("end", onEnd);
    socket.on("close", onEnd);

    // error は必ず受ける（受けないと例外で落ちるため）。結果は socket_error として返す
    socket.on("error", (error: Error) => {
      fail("socket_error", error.message);
    });

    if (socket.destroyed || socket.readableEnded) {
      return fail("socket_error", "socket は既に閉じられています");
    }

    timer = setTimeout(() => {
      fail("timeout", `${timeoutMs}ms 以内に応答を読み終えられませんでした`);
    }, timeoutMs);

    socket.write(requestText);
  });
}
