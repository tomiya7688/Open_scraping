// RFC 6455 の WebSocket フレームを解析する純粋関数の集まり（I/O なし、Node 標準のみ）

// 1 ペイロードの上限（1MiB）
const MAX_PAYLOAD_BYTES = 1024 * 1024;

// 予約済みのオペコード（非制御: 3-7、制御: 11-15）
const RESERVED_OPCODES = new Set([3, 4, 5, 6, 7, 11, 12, 13, 14, 15]);

// base64 として正しい形式（4 文字単位、末尾の = パディングのみ）
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/*
{
  "責務": { "decodeBase64Strict": "base64 文字列を厳密に検査し、Buffer に変換する" },
  "処理": [
    "文字列でない入力（null を含む）は INVALID_BASE64 にする",
    "正規表現で base64 の形式（文字種と 4 文字単位、= パディング）を確認する",
    "形式が正しければ Buffer.from で復号する"
  ],
  "引数": { "text": "base64 文字列。文字列以外は不正として扱う" },
  "戻り値": { "result": "形式が正しい時は { ok:true, bytes: Buffer }、不正な時は { ok:false, reason:\"INVALID_BASE64\" }" },
  "補足": [ "Buffer.from は不正文字を黙って捨てるため、先に形式を検査する" ]
}
*/
function decodeBase64Strict(text) {
  // 文字列でない入力は正規表現に渡す前に不正とする（null で TypeError にしない）
  if (typeof text !== "string" || !BASE64_PATTERN.test(text)) return { ok: false, reason: "INVALID_BASE64" };
  return { ok: true, bytes: Buffer.from(text, "base64") };
}

/*
{
  "責務": { "readFrame": "バイト列の位置 offset から 1 つのフレームを読み、次の位置を返す" },
  "処理": [
    "先頭 2 バイトからヘッダーを読み、予約ビットと予約オペコードを確認する",
    "拡張長（16bit / 64bit）を読み、制御フレームの長さ上限と 1MiB 上限を確認する",
    "マスクキーがあれば読み、ペイロードを切り出してマスクを外す",
    "オペコードが 1 なら UTF-8 の文字列、それ以外は base64 にして返す"
  ],
  "引数": {
    "bytes": "フレームを含む Buffer 全体",
    "offset": "このフレームの先頭位置（バイト）"
  },
  "戻り値": {
    "result": "成功時は { ok:true, frame, next }（next は次のフレームの先頭位置）、失敗時は { ok:false, reason }"
  },
  "エラー": {
    "INCOMPLETE_FRAME": "ヘッダーまたはペイロードが途中で切れている",
    "RESERVED_BITS": "RSV1〜RSV3 のいずれかが立っている",
    "RESERVED_OPCODE": "予約済みのオペコード",
    "CONTROL_FRAME_TOO_LARGE": "制御フレームの長さが 125 を超える",
    "TOO_LARGE": "ペイロードが 1MiB を超える",
    "INVALID_LENGTH": "64bit 長の最上位ビットが立っている",
    "INVALID_UTF8": "オペコード 1 のペイロードが UTF-8 として不正"
  },
  "補足": [ "長さの上限は、ペイロードを読む前（宣言された長さで）確認する" ]
}
*/
function readFrame(bytes, offset) {
  // 先頭 2 バイト（FIN・RSV・オペコード、MASK・長さ）が必要
  if (bytes.length - offset < 2) return { ok: false, reason: "INCOMPLETE_FRAME" };

  const first = bytes[offset];
  const second = bytes[offset + 1];
  const fin = (first & 0x80) !== 0;
  // RSV1〜RSV3 は拡張が無い限り 0 でなければならない
  if ((first & 0x70) !== 0) return { ok: false, reason: "RESERVED_BITS" };
  const opcode = first & 0x0f;
  if (RESERVED_OPCODES.has(opcode)) return { ok: false, reason: "RESERVED_OPCODE" };
  const masked = (second & 0x80) !== 0;
  const isControl = opcode >= 8;

  // 拡張長の分だけ位置を進める
  let position = offset + 2;
  let payloadLength = second & 0x7f;
  if (payloadLength === 126) {
    if (bytes.length - position < 2) return { ok: false, reason: "INCOMPLETE_FRAME" };
    payloadLength = bytes.readUInt16BE(position);
    position += 2;
  } else if (payloadLength === 127) {
    if (bytes.length - position < 8) return { ok: false, reason: "INCOMPLETE_FRAME" };
    // 64bit 長の最上位ビットは 0 でなければならない
    if ((bytes[position] & 0x80) !== 0) return { ok: false, reason: "INVALID_LENGTH" };
    // 2^53 未満の長さは Number で正確に扱える。上限を超える値は TOO_LARGE 側で弾く
    const high = bytes.readUInt32BE(position);
    const low = bytes.readUInt32BE(position + 4);
    payloadLength = high * 0x100000000 + low;
    position += 8;
  }

  // 制御フレームは 125 バイト以下、全フレームは 1MiB 以下（読む前に宣言値で確認）
  if (isControl && payloadLength > 125) return { ok: false, reason: "CONTROL_FRAME_TOO_LARGE" };
  if (payloadLength > MAX_PAYLOAD_BYTES) return { ok: false, reason: "TOO_LARGE" };

  // マスクキー（4 バイト）
  let maskKey = null;
  if (masked) {
    if (bytes.length - position < 4) return { ok: false, reason: "INCOMPLETE_FRAME" };
    maskKey = bytes.subarray(position, position + 4);
    position += 4;
  }

  // ペイロードが全部届いているか確認する
  if (bytes.length - position < payloadLength) return { ok: false, reason: "INCOMPLETE_FRAME" };
  // 元のバイト列を書き換えないよう、コピーしてからマスクを外す
  const payload = Buffer.from(bytes.subarray(position, position + payloadLength));
  if (maskKey !== null) {
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] ^= maskKey[i % 4];
    }
  }
  const next = position + payloadLength;

  if (opcode === 1) {
    // テキストフレームは UTF-8 として厳密に復号する
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(payload);
    } catch {
      return { ok: false, reason: "INVALID_UTF8" };
    }
    return { ok: true, frame: { fin, opcode, masked, payload_text: text }, next };
  }

  return {
    ok: true,
    frame: { fin, opcode, masked, payload_base64: payload.toString("base64") },
    next
  };
}

/*
{
  "責務": { "decodeFrames": "base64 で渡された WebSocket のバイト列を先頭から順にフレームへ分解する" },
  "処理": [
    "decodeBase64Strict で base64 を Buffer にする（不正なら失敗を返す）",
    "先頭から readFrame を繰り返し、末尾まで読み切るまで続ける",
    "途中で失敗したら、その reason を返す（部分的な結果は返さない）"
  ],
  "引数": { "base64": "フレーム列を base64 にした文字列。空文字なら frames は空配列になる" },
  "戻り値": {
    "result": "成功時は { ok:true, frames:[{ fin, opcode, masked, payload_text | payload_base64 }] }、失敗時は { ok:false, reason }"
  },
  "副作用": "なし（I/O を行わない）",
  "補足": [
    "opcode が 1 のフレームは payload_text、それ以外は payload_base64 を持つ",
    "fin は FIN ビットの真偽値、masked は MASK ビットの真偽値"
  ]
}
*/
export function decodeFrames(base64) {
  const decoded = decodeBase64Strict(base64);
  if (!decoded.ok) return decoded;

  const bytes = decoded.bytes;
  const frames = [];
  let offset = 0;
  // 末尾に達するまでフレームを順に読む
  while (offset < bytes.length) {
    const result = readFrame(bytes, offset);
    if (!result.ok) return result;
    frames.push(result.frame);
    offset = result.next;
  }
  return { ok: true, frames };
}
