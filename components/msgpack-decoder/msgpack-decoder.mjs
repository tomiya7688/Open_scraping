/*
{
  "責務": { "decodeMsgpack": "バイト列の先頭から MessagePack を 1 つ復号し、JavaScript の値として返す" },
  "処理": [
    "読み取り位置を 0 にして、先頭の値を再帰的に読む",
    "読み終えた後に余りのバイトがあれば TRAILING_BYTES にする",
    "途中で切れた入力や不正な型バイトは INVALID にする",
    "ext 型は内容を読まずに UNSUPPORTED_EXT にする",
    "入れ子の深さが 64 を超えたら、子を読まずに TOO_DEEP にする"
  ],
  "引数": { "bytes": "復号するバイト列（Uint8Array または Buffer）" },
  "戻り値": "成功時は { ok: true, value }、失敗時は { ok: false, reason }。reason は INVALID・TRAILING_BYTES・UNSUPPORTED_EXT・TOO_DEEP のいずれか",
  "副作用": "なし（入力のバイト列を読むだけで、外部への I/O を行わない）",
  "エラー": "復号中の失敗は内部の DecodeFailure で伝え、この関数の中で reason に変換して返す。それ以外の例外は再送出する",
  "補足": [
    "int64 の範囲や Number.MAX_SAFE_INTEGER を超える整数は精度を保つため 10 進数の文字列で返す",
    "bin は base64 文字列で返す",
    "map のキーが文字列でなければ JSON.stringify した文字列をキーにする",
    "map は Object.create(null) に入れ、__proto__ などのキーでプロトタイプを汚さない"
  ]
}
*/

// 入れ子の深さの上限（最上位の配列・map を深さ 1 とする）
const MAX_DEPTH = 64;

// 数値として精度を保てる整数の上限（この範囲外の整数は文字列にする）
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIG = BigInt(Number.MIN_SAFE_INTEGER);

// UTF-8 として厳密に復号する。BOM を取り除かないよう ignoreBOM を true にする
const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// 標準 base64 の厳密な形式（パディング込みで 4 文字単位、空白や base64url は不可）
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/*
{
  "責務": { "DecodeFailure": "復号の途中で発生した失敗を reason 付きで呼び出し元へ伝える例外" },
  "フィールド": { "reason": "INVALID・TRAILING_BYTES・UNSUPPORTED_EXT・TOO_DEEP のいずれか" }
}
*/
class DecodeFailure extends Error {
  // 引数 reason を保持して例外を作る
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

/*
{
  "責務": { "decodeMsgpack": "バイト列の先頭から MessagePack を 1 つ復号する" },
  "引数": { "bytes": "復号するバイト列（Uint8Array または Buffer）。それ以外（null を含む）は INVALID" },
  "戻り値": "{ ok: true, value } または { ok: false, reason }",
  "補足": "例外は投げず、型が合わない入力は ok:false にする"
}
*/
export function decodeMsgpack(bytes) {
  // Uint8Array（Buffer を含む）以外は読み取る前に不正とする
  if (!(bytes instanceof Uint8Array)) return { ok: false, reason: "INVALID" };
  // 読み取り位置を持つ状態。DataView は部分配列の開始位置も考慮して作る
  const state = {
    bytes,
    view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    offset: 0
  };
  try {
    const value = readValue(state, 0);
    // 1 つの値を読み終えた後に余りがあれば不正とする
    if (state.offset !== bytes.length) return { ok: false, reason: "TRAILING_BYTES" };
    return { ok: true, value };
  } catch (error) {
    if (error instanceof DecodeFailure) return { ok: false, reason: error.reason };
    throw error;
  }
}

/*
{
  "責務": { "decodeMsgpackBase64": "標準 base64 文字列を復号し、その中の MessagePack を 1 つ復号する" },
  "処理": [
    "文字列でない、または base64 の形式に合わない時は INVALID にする",
    "形式が正しければバイト列にして decodeMsgpack に渡す"
  ],
  "引数": { "text": "標準 base64 の文字列（パディング込み）" },
  "戻り値": "{ ok: true, value } または { ok: false, reason }"
}
*/
export function decodeMsgpackBase64(text) {
  if (typeof text !== "string" || !BASE64_PATTERN.test(text)) {
    return { ok: false, reason: "INVALID" };
  }
  return decodeMsgpack(Buffer.from(text, "base64"));
}

/*
{
  "責務": { "readValue": "現在位置の 1 つの値を、型バイトに従って読む" },
  "処理": [
    "型バイトで分類し、fixint・fixmap・fixarray・fixstr を先に判定する",
    "残りの型は個別に読み、ext 型は内容を読まずに UNSUPPORTED_EXT にする",
    "0xc1 など未使用の型バイトは INVALID にする"
  ],
  "引数": {
    "state": "{ bytes, view, offset } の読み取り状態",
    "depth": "この値を含む親コンテナの深さ（最上位は 0）"
  },
  "戻り値": "復号した値（null・boolean・number・string・配列・Object.create(null) の map）"
}
*/
function readValue(state, depth) {
  const type = readU8(state);

  // positive fixint（0x00〜0x7f）
  if (type <= 0x7f) return type;
  // negative fixint（0xe0〜0xff）
  if (type >= 0xe0) return type - 0x100;
  // fixmap（0x80〜0x8f）
  if (type >= 0x80 && type <= 0x8f) return readMap(state, type & 0x0f, depth);
  // fixarray（0x90〜0x9f）
  if (type >= 0x90 && type <= 0x9f) return readArray(state, type & 0x0f, depth);
  // fixstr（0xa0〜0xbf）
  if (type >= 0xa0 && type <= 0xbf) return readStr(state, type & 0x1f);

  switch (type) {
    case 0xc0:
      return null;
    case 0xc2:
      return false;
    case 0xc3:
      return true;
    case 0xc4:
      return readBin(state, readU8(state));
    case 0xc5:
      return readBin(state, readU16(state));
    case 0xc6:
      return readBin(state, readU32(state));
    // ext 8・ext 16・ext 32・fixext 1/2/4/8/16（timestamp を含む）は非対応
    case 0xc7:
    case 0xc8:
    case 0xc9:
    case 0xd4:
    case 0xd5:
    case 0xd6:
    case 0xd7:
    case 0xd8:
      throw new DecodeFailure("UNSUPPORTED_EXT");
    case 0xca:
      return readFloat32(state);
    case 0xcb:
      return readFloat64(state);
    case 0xcc:
      return readU8(state);
    case 0xcd:
      return readU16(state);
    case 0xce:
      return readU32(state);
    case 0xcf:
      return readBigIntValue(state, false);
    case 0xd0:
      return readI8(state);
    case 0xd1:
      return readI16(state);
    case 0xd2:
      return readI32(state);
    case 0xd3:
      return readBigIntValue(state, true);
    case 0xd9:
      return readStr(state, readU8(state));
    case 0xda:
      return readStr(state, readU16(state));
    case 0xdb:
      return readStr(state, readU32(state));
    case 0xdc:
      return readArray(state, readU16(state), depth);
    case 0xdd:
      return readArray(state, readU32(state), depth);
    case 0xde:
      return readMap(state, readU16(state), depth);
    case 0xdf:
      return readMap(state, readU32(state), depth);
    // 0xc1 は仕様上の未使用値、その他も定義外のため不正とする
    default:
      throw new DecodeFailure("INVALID");
  }
}

/*
{
  "責務": { "readArray": "要素数分の値を読み、配列にする" },
  "処理": [
    "子の深さを求め、MAX_DEPTH を超えたら子を読まずに TOO_DEEP にする",
    "要素数分、readValue で順に読んで push する（事前確保はしない）"
  ],
  "引数": {
    "state": "読み取り状態",
    "count": "要素数",
    "depth": "親コンテナの深さ"
  },
  "戻り値": "復号した要素の配列"
}
*/
function readArray(state, count, depth) {
  const childDepth = depth + 1;
  if (childDepth > MAX_DEPTH) throw new DecodeFailure("TOO_DEEP");

  // 宣言された要素数を信用して事前確保せず、実際に読めた分だけ溜める
  const items = [];
  for (let i = 0; i < count; i += 1) {
    items.push(readValue(state, childDepth));
  }
  return items;
}

/*
{
  "責務": { "readMap": "要素数分のキーと値を読み、Object.create(null) の map にする" },
  "処理": [
    "子の深さを求め、MAX_DEPTH を超えたら子を読まずに TOO_DEEP にする",
    "キーと値を順に読み、キーは keyToString で文字列にする",
    "プロトタイプを持たないオブジェクトへ代入するため、__proto__ などでも汚染しない"
  ],
  "引数": {
    "state": "読み取り状態",
    "count": "組の数",
    "depth": "親コンテナの深さ"
  },
  "戻り値": "キーを文字列にした map（プロトタイプを持たないオブジェクト）"
}
*/
function readMap(state, count, depth) {
  const childDepth = depth + 1;
  if (childDepth > MAX_DEPTH) throw new DecodeFailure("TOO_DEEP");

  const result = Object.create(null);
  for (let i = 0; i < count; i += 1) {
    const key = keyToString(readValue(state, childDepth));
    result[key] = readValue(state, childDepth);
  }
  return result;
}

/*
{
  "責務": { "keyToString": "map のキーを、オブジェクトのキーに使える文字列にする" },
  "処理": [
    "文字列のキーはそのまま返す",
    "文字列以外は JSON.stringify で文字列にする"
  ],
  "引数": { "key": "復号したキーの値" },
  "戻り値": "文字列のキー"
}
*/
function keyToString(key) {
  return typeof key === "string" ? key : JSON.stringify(key);
}

/*
{
  "責務": { "readStr": "指定バイト数の UTF-8 文字列を読む" },
  "処理": [
    "残りのバイト数が足りなければ INVALID にする",
    "厳密な UTF-8 として復号し、不正な列は INVALID にする"
  ],
  "引数": {
    "state": "読み取り状態",
    "length": "バイト数"
  },
  "戻り値": "復号した文字列"
}
*/
function readStr(state, length) {
  const slice = readSlice(state, length);
  try {
    return utf8Decoder.decode(slice);
  } catch {
    throw new DecodeFailure("INVALID");
  }
}

/*
{
  "責務": { "readBin": "指定バイト数のバイナリを読み、base64 文字列にする" },
  "処理": [
    "残りのバイト数が足りなければ INVALID にする",
    "読んだ範囲をコピーして base64 にする"
  ],
  "引数": {
    "state": "読み取り状態",
    "length": "バイト数"
  },
  "戻り値": "base64 文字列"
}
*/
function readBin(state, length) {
  return Buffer.from(readSlice(state, length)).toString("base64");
}

/*
{
  "責務": { "readBigIntValue": "8 バイトの整数を読み、精度を保てる範囲なら number、超えるなら 10 進数の文字列にする" },
  "処理": [
    "符号付きか符号なしかに応じて 8 バイトを BigInt として読む",
    "Number.MAX_SAFE_INTEGER の範囲内なら number にする",
    "範囲外は精度が落ちないよう 10 進数の文字列にする"
  ],
  "引数": {
    "state": "読み取り状態",
    "signed": "true なら符号付き（int64）、false なら符号なし（uint64）"
  },
  "戻り値": "number または 10 進数の文字列"
}
*/
function readBigIntValue(state, signed) {
  need(state, 8);
  const big = signed
    ? state.view.getBigInt64(state.offset, false)
    : state.view.getBigUint64(state.offset, false);
  state.offset += 8;
  if (big <= MAX_SAFE_BIG && big >= MIN_SAFE_BIG) return Number(big);
  return big.toString();
}

/*
{
  "責務": { "readFloat32": "4 バイトの big-endian 浮動小数点数を読む" },
  "処理": [
    "残りのバイト数が足りなければ INVALID にする",
    "DataView で big-endian として読む"
  ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readFloat32(state) {
  need(state, 4);
  const value = state.view.getFloat32(state.offset, false);
  state.offset += 4;
  return value;
}

/*
{
  "責務": { "readFloat64": "8 バイトの big-endian 倍精度浮動小数点数を読む" },
  "処理": [
    "残りのバイト数が足りなければ INVALID にする",
    "DataView で big-endian として読む"
  ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readFloat64(state) {
  need(state, 8);
  const value = state.view.getFloat64(state.offset, false);
  state.offset += 8;
  return value;
}

/*
{
  "責務": { "readU8": "1 バイトの符号なし整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "1 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number（0〜255）"
}
*/
function readU8(state) {
  need(state, 1);
  const value = state.view.getUint8(state.offset);
  state.offset += 1;
  return value;
}

/*
{
  "責務": { "readI8": "1 バイトの符号付き整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "1 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number（-128〜127）"
}
*/
function readI8(state) {
  need(state, 1);
  const value = state.view.getInt8(state.offset);
  state.offset += 1;
  return value;
}

/*
{
  "責務": { "readU16": "2 バイトの big-endian 符号なし整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "2 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readU16(state) {
  need(state, 2);
  const value = state.view.getUint16(state.offset, false);
  state.offset += 2;
  return value;
}

/*
{
  "責務": { "readI16": "2 バイトの big-endian 符号付き整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "2 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readI16(state) {
  need(state, 2);
  const value = state.view.getInt16(state.offset, false);
  state.offset += 2;
  return value;
}

/*
{
  "責務": { "readU32": "4 バイトの big-endian 符号なし整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "4 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readU32(state) {
  need(state, 4);
  const value = state.view.getUint32(state.offset, false);
  state.offset += 4;
  return value;
}

/*
{
  "責務": { "readI32": "4 バイトの big-endian 符号付き整数を読む" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "4 バイト進めて値を返す" ],
  "引数": { "state": "読み取り状態" },
  "戻り値": "number"
}
*/
function readI32(state) {
  need(state, 4);
  const value = state.view.getInt32(state.offset, false);
  state.offset += 4;
  return value;
}

/*
{
  "責務": { "readSlice": "指定バイト数の部分配列を読み、読み取り位置を進める" },
  "処理": [ "残りのバイト数が足りなければ INVALID にする", "部分配列（コピーしない）を返し、位置を進める" ],
  "引数": {
    "state": "読み取り状態",
    "length": "バイト数"
  },
  "戻り値": "Uint8Array の部分配列"
}
*/
function readSlice(state, length) {
  need(state, length);
  const slice = state.bytes.subarray(state.offset, state.offset + length);
  state.offset += length;
  return slice;
}

/*
{
  "責務": { "need": "あと n バイト読めることを確認する" },
  "処理": [ "残りのバイト数が n 未満なら、途中で切れた入力として INVALID にする" ],
  "引数": {
    "state": "読み取り状態",
    "n": "必要なバイト数"
  },
  "戻り値": "なし（不足時は DecodeFailure を投げる）",
  "エラー": { "DecodeFailure": "残りのバイト数が足りない時（reason は INVALID）" }
}
*/
function need(state, n) {
  if (state.offset + n > state.bytes.length) throw new DecodeFailure("INVALID");
}
