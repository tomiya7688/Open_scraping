// 上限: 入れ子の深さ。これを超える CBOR は depth_exceeded で失敗させる（再帰の暴走防止）。
const MAX_CBOR_DEPTH = 32;
// Protobuf のフィールド番号の上限（2^29 - 1）
const MAX_PROTOBUF_FIELD_NUMBER = 536870911n;
// 2^64 - 1 を超える値は uint64 の範囲外
const UINT64_LIMIT = (1n << 64n) - 1n;

// 失敗理由の一覧（worker が reason としてそのまま返す）
const REASON = {
  INPUT_NOT_BYTES: "input_not_bytes",
  TRUNCATED: "truncated_input",
  VARINT_TOO_LONG: "varint_too_long",
  VARINT_OVERFLOW: "varint_overflow",
  INVALID_FIELD_NUMBER: "invalid_field_number",
  UNSUPPORTED_WIRE_TYPE: "unsupported_wire_type",
  INVALID_ADDITIONAL_INFO: "invalid_additional_info",
  INDEFINITE_LENGTH: "indefinite_length_unsupported",
  UNSUPPORTED_TAG: "unsupported_tag",
  UNSUPPORTED_SIMPLE_VALUE: "unsupported_simple_value",
  INVALID_UTF8: "invalid_utf8",
  DEPTH_EXCEEDED: "depth_exceeded",
  TRAILING_BYTES: "trailing_bytes"
};

// wire type 番号から名前への対応（Protobuf の仕様どおり）
const WIRE_TYPE_NAMES = {
  0: "varint",
  1: "fixed64",
  2: "length_delimited",
  5: "fixed32"
};

/*
{
  "責務": { "toBuffer": "Uint8Array を Buffer として扱える形に変換する" },
  "処理": [ "Uint8Array でなければ null を返す", "同じメモリを指す Buffer を作る" ],
  "引数": { "bytes": "入力のバイト列" },
  "戻り値": { "buffer": "Buffer、または変換できない場合は null" },
  "補足": [ "コピーはせず、元のメモリを共有する" ]
}
*/
function toBuffer(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/*
{
  "責務": { "readVarint": "位置 pos から Protobuf の varint を 1 つ読む" },
  "処理": [
    "1 バイトずつ下位 7 ビットを積む",
    "継続ビットが 0 になった時点で終わる",
    "10 バイトを超える、または uint64 を超える場合は失敗にする"
  ],
  "引数": {
    "buf": "入力の Buffer",
    "pos": "読み取り開始位置"
  },
  "戻り値": { "ok": "成功なら true", "value": "uint64 の BigInt", "pos": "読み終えた次の位置", "reason": "失敗時の理由" }
}
*/
function readVarint(buf, pos) {
  let value = 0n;
  // 1 バイトあたり 7 ビットなので、10 バイトで 70 ビットまで読める（uint64 は 64 ビット）
  for (let i = 0; i < 10; i += 1) {
    if (pos + i >= buf.length) return { ok: false, reason: REASON.TRUNCATED };
    const byte = buf[pos + i];
    const payload = BigInt(byte & 0x7f);
    // 10 バイト目は下位 1 ビットしか有効でない
    if (i === 9 && payload > 1n) return { ok: false, reason: REASON.VARINT_OVERFLOW };
    value |= payload << BigInt(7 * i);
    if ((byte & 0x80) === 0) {
      if (value > UINT64_LIMIT) return { ok: false, reason: REASON.VARINT_OVERFLOW };
      return { ok: true, value, pos: pos + i + 1 };
    }
  }
  // 継続ビットが 10 バイト目まで立ったままなら長すぎる
  return { ok: false, reason: REASON.VARINT_TOO_LONG };
}

/*
{
  "責務": { "decodeProtobuf": "Protobuf の wire format を、フィールド番号と wire type の一覧に分解する" },
  "処理": [
    "入力を Buffer に変換する",
    "先頭から key（varint）を読み、フィールド番号と wire type を取り出す",
    "wire type に応じて値を読む（varint / fixed64 / length-delimited / fixed32）",
    "末尾まで繰り返し、一覧を返す"
  ],
  "引数": { "bytes": "Protobuf の wire format のバイト列（Uint8Array または Buffer）" },
  "戻り値": {
    "ok": "成功なら true",
    "fields": "[{ field_number, wire_type, wire_type_name, value | value_base64 + length }] の配列",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "input_not_bytes": "入力が Uint8Array でない",
    "truncated_input": "値の途中で入力が終わる",
    "varint_too_long": "varint が 10 バイトを超えて続く",
    "varint_overflow": "varint が uint64 を超える",
    "invalid_field_number": "フィールド番号が 0 または 2^29 - 1 を超える",
    "unsupported_wire_type": "wire type 3・4（group）・6・7 が現れた"
  },
  "補足": [
    "varint と fixed64 の値は uint64 の 10 進文字列、fixed32 は number",
    "length-delimited は中身を解釈せず base64 で返す（埋め込みメッセージは再帰しない）",
    "プロトコルの型定義は使わず、wire format の範囲だけを扱う"
  ]
}
*/
export function decodeProtobuf(bytes) {
  const buf = toBuffer(bytes);
  if (buf === null) return { ok: false, reason: REASON.INPUT_NOT_BYTES };

  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    // key（varint）を読み、フィールド番号と wire type に分ける
    const key = readVarint(buf, pos);
    if (!key.ok) return key;
    pos = key.pos;

    const fieldNumber = key.value >> 3n;
    const wireType = Number(key.value & 7n);
    if (fieldNumber === 0n || fieldNumber > MAX_PROTOBUF_FIELD_NUMBER) {
      return { ok: false, reason: REASON.INVALID_FIELD_NUMBER };
    }
    if (!Object.prototype.hasOwnProperty.call(WIRE_TYPE_NAMES, wireType)) {
      return { ok: false, reason: REASON.UNSUPPORTED_WIRE_TYPE };
    }
    const base = { field_number: Number(fieldNumber), wire_type: wireType, wire_type_name: WIRE_TYPE_NAMES[wireType] };

    // wire type ごとに値を読み、次のフィールドの位置へ進める
    if (wireType === 0) {
      const v = readVarint(buf, pos);
      if (!v.ok) return v;
      pos = v.pos;
      fields.push({ ...base, value: v.value.toString() });
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) return { ok: false, reason: REASON.TRUNCATED };
      fields.push({ ...base, value: buf.readBigUInt64LE(pos).toString() });
      pos += 8;
    } else if (wireType === 2) {
      const len = readVarint(buf, pos);
      if (!len.ok) return len;
      pos = len.pos;
      // 長さが残りのバイト数を超えるなら途中で切れている
      if (len.value > BigInt(buf.length - pos)) return { ok: false, reason: REASON.TRUNCATED };
      const size = Number(len.value);
      fields.push({ ...base, length: size, value_base64: Buffer.from(buf.subarray(pos, pos + size)).toString("base64") });
      pos += size;
    } else {
      // wire type 5（fixed32）
      if (pos + 4 > buf.length) return { ok: false, reason: REASON.TRUNCATED };
      fields.push({ ...base, value: buf.readUInt32LE(pos) });
      pos += 4;
    }
  }
  return { ok: true, fields };
}

/*
{
  "責務": { "readArgument": "CBOR の初期バイトの追加情報から引数（長さや値）を読む" },
  "処理": [
    "追加情報 0〜23 はその値をそのまま引数にする",
    "24〜27 は後続の 1・2・4・8 バイトを big-endian で読む",
    "28〜30 は予約済みなので失敗にする",
    "31（不定長）は未対応として失敗にする"
  ],
  "引数": {
    "buf": "入力の Buffer",
    "pos": "追加情報の直後の位置",
    "info": "初期バイトの下位 5 ビット"
  },
  "戻り値": { "ok": "成功なら true", "value": "引数の BigInt", "pos": "読み終えた次の位置", "reason": "失敗時の理由" }
}
*/
function readArgument(buf, pos, info) {
  if (info < 24) return { ok: true, value: BigInt(info), pos };
  if (info === 31) return { ok: false, reason: REASON.INDEFINITE_LENGTH };
  if (info > 27) return { ok: false, reason: REASON.INVALID_ADDITIONAL_INFO };
  // 24 → 1 バイト、25 → 2 バイト、26 → 4 バイト、27 → 8 バイト
  const size = 1 << (info - 24);
  if (pos + size > buf.length) return { ok: false, reason: REASON.TRUNCATED };
  let value = 0n;
  for (let i = 0; i < size; i += 1) {
    value = (value << 8n) | BigInt(buf[pos + i]);
  }
  return { ok: true, value, pos: pos + size };
}

/*
{
  "責務": { "readItem": "位置 pos から CBOR のデータ項目を 1 つ読み、中間表現にする" },
  "処理": [
    "初期バイトの上位 3 ビット（major type）で分岐する",
    "整数・バイト列・文字列は値を読む",
    "配列・マップは要素数の分だけ再帰的に読む",
    "タグ・浮動小数・単純値は未対応として失敗にする"
  ],
  "引数": {
    "buf": "入力の Buffer",
    "pos": "項目の先頭位置",
    "depth": "現在の入れ子の深さ（0 から始まる）"
  },
  "戻り値": { "ok": "成功なら true", "item": "中間表現の項目", "pos": "読み終えた次の位置", "reason": "失敗時の理由" },
  "エラー": {
    "depth_exceeded": "入れ子が MAX_CBOR_DEPTH を超える",
    "truncated_input": "長さや要素が入力の残りを超える"
  },
  "補足": [
    "中間表現は integer（10 進文字列）、bytes（base64）、text（文字列）、array（items）、map（entries）",
    "要素数は残りのバイト数で上限を見て、巨大な配列の確保を防ぐ"
  ]
}
*/
function readItem(buf, pos, depth) {
  if (depth > MAX_CBOR_DEPTH) return { ok: false, reason: REASON.DEPTH_EXCEEDED };
  if (pos >= buf.length) return { ok: false, reason: REASON.TRUNCATED };

  // 初期バイトを major type と追加情報に分ける
  const head = buf[pos];
  const major = head >> 5;
  const info = head & 0x1f;

  // major 7（単純値・浮動小数）と 6（タグ）は未対応なので、引数を読む前に失敗にする
  if (major === 6) return { ok: false, reason: REASON.UNSUPPORTED_TAG };
  if (major === 7) return { ok: false, reason: REASON.UNSUPPORTED_SIMPLE_VALUE };

  const arg = readArgument(buf, pos + 1, info);
  if (!arg.ok) return arg;
  const n = arg.value;
  const next = arg.pos;
  // 残りのバイト数（長さの検査に使う）
  const remaining = BigInt(buf.length - next);

  if (major === 0) {
    return { ok: true, item: { type: "integer", value: n.toString() }, pos: next };
  }
  if (major === 1) {
    // CBOR の負の整数は -1 - n
    return { ok: true, item: { type: "integer", value: (-1n - n).toString() }, pos: next };
  }
  if (major === 2 || major === 3) {
    if (n > remaining) return { ok: false, reason: REASON.TRUNCATED };
    const size = Number(n);
    const slice = buf.subarray(next, next + size);
    if (major === 2) {
      return { ok: true, item: { type: "bytes", value_base64: Buffer.from(slice).toString("base64") }, pos: next + size };
    }
    // 文字列は UTF-8 として厳密に解釈し、不正なら失敗にする
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(slice);
      return { ok: true, item: { type: "text", value: text }, pos: next + size };
    } catch {
      return { ok: false, reason: REASON.INVALID_UTF8 };
    }
  }
  if (major === 4) {
    // 各要素は 1 バイト以上を使うので、要素数が残りを超えたら途中で切れている
    if (n > remaining) return { ok: false, reason: REASON.TRUNCATED };
    const items = [];
    let p = next;
    for (let i = 0n; i < n; i += 1n) {
      const child = readItem(buf, p, depth + 1);
      if (!child.ok) return child;
      items.push(child.item);
      p = child.pos;
    }
    return { ok: true, item: { type: "array", items }, pos: p };
  }
  // major 5（マップ）: 1 組あたり最低 2 バイトなので、2 倍して残りと比べる
  if (n * 2n > remaining) return { ok: false, reason: REASON.TRUNCATED };
  const entries = [];
  let p = next;
  for (let i = 0n; i < n; i += 1n) {
    const key = readItem(buf, p, depth + 1);
    if (!key.ok) return key;
    const value = readItem(buf, key.pos, depth + 1);
    if (!value.ok) return value;
    entries.push({ key: key.item, value: value.item });
    p = value.pos;
  }
  return { ok: true, item: { type: "map", entries }, pos: p };
}

/*
{
  "責務": { "decodeCbor": "最小限の CBOR（整数・バイト列・文字列・配列・マップ）を 1 つのデータ項目として読む" },
  "処理": [
    "入力を Buffer に変換する",
    "先頭の 1 項目を readItem で読む",
    "項目の後に余りのバイトがあれば失敗にする",
    "中間表現の項目を返す"
  ],
  "引数": { "bytes": "CBOR のバイト列（Uint8Array または Buffer）" },
  "戻り値": { "ok": "成功なら true", "value": "中間表現の項目", "reason": "失敗時の理由" },
  "エラー": {
    "input_not_bytes": "入力が Uint8Array でない",
    "unsupported_tag": "タグ（major 6）が現れた",
    "unsupported_simple_value": "単純値・浮動小数（major 7）が現れた",
    "indefinite_length_unsupported": "不定長の項目が現れた",
    "invalid_additional_info": "予約済みの追加情報が現れた",
    "invalid_utf8": "文字列が不正な UTF-8",
    "trailing_bytes": "1 項目の後に余りのバイトがある",
    "depth_exceeded": "入れ子が深すぎる",
    "truncated_input": "途中で入力が終わる"
  },
  "補足": [ "integer は exact な 10 進文字列で返す（安全な整数範囲に限らない）" ]
}
*/
export function decodeCbor(bytes) {
  const buf = toBuffer(bytes);
  if (buf === null) return { ok: false, reason: REASON.INPUT_NOT_BYTES };

  const item = readItem(buf, 0, 0);
  if (!item.ok) return item;
  // 1 項目だけを対象にするため、余りのバイトは不正とする
  if (item.pos !== buf.length) return { ok: false, reason: REASON.TRAILING_BYTES };
  return { ok: true, value: item.item };
}

export { REASON };
