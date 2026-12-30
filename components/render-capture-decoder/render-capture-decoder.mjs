/*
{
  "責務": "描画結果の画像データ（base64）の先頭だけを読み、形式（PNG / JPEG）と寸法を取り出す。ピクセルの復号と描画は行わない",
  "処理": "サイズ上限と base64 の形式を検査し、先頭バイトからシグネチャを判定する。PNG は IHDR、JPEG は SOF マーカーから寸法を読み、mime との食い違いを付ける",
  "引数": "inputs: { data_base64: base64 文字列, mime: 宣言された MIME 文字列（省略可）, max_base64_length: base64 長の上限（省略時は 50MiB 相当）}",
  "戻り値": "成功 { ok: true, value: { format, width, height, mismatch } }、失敗 { ok: false, reason }。format は png / jpeg、mismatch は宣言 MIME と実際の形式が食い違う時に true",
  "補足": [ "失敗の reason は小文字の英字と下線で表す（shim がそのままエラーコードにする）", "ネットワーク・ファイル書込みは行わない" ]
}
*/

// 既定の base64 長の上限（50MiB 相当の文字数）
const DEFAULT_MAX_BASE64_LENGTH = 50 * 1024 * 1024;
// PNG のシグネチャ（8 バイト）
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// PNG の寸法として許す最大値（PNG 仕様の 2^31-1）
const MAX_PNG_DIMENSION = 0x7fffffff;
// 色種ごとに許すビット深度（PNG 仕様）
const PNG_ALLOWED_BIT_DEPTHS = Object.freeze({
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16]
});
// 宣言 MIME から形式名への対応表（パラメータ除去・小文字化した後の値で引く）
const MIME_FORMAT = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/pjpeg": "jpeg"
});
// 形式を宣言しないとみなす MIME（食い違い判定をしない）
const GENERIC_MIME = new Set(["", "application/octet-stream"]);

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "isCanonicalBase64": "base64 文字列が正しい形式で、復号結果と一致するかを判定する" },
  "処理": [ "文字列の長さが 4 の倍数かを見る", "復号したバイト列を再び base64 にし、元の文字列と完全に一致するかを比べる" ],
  "引数": {
    "text": "判定する base64 文字列",
    "bytes": "text を復号した Buffer"
  },
  "戻り値": { "result": "正しい base64 なら true" },
  "補足": [ "正規表現は大きな入力でスタックを使い切るため使わない", "不正な文字は復号時に無視されるため、再エンコードの比較で弾く" ]
}
*/
function isCanonicalBase64(text, bytes) {
  // 4 文字単位でなければ base64 として不正
  if (text.length % 4 !== 0) return false;
  return bytes.toString("base64") === text;
}

/*
{
  "責務": { "readPng": "PNG の先頭（シグネチャと IHDR）から寸法を読む" },
  "処理": [
    "シグネチャが一致するかを確かめる",
    "最初のチャンクが長さ 13 の IHDR であることを確かめる",
    "幅・高さを読み、0 や上限超えを不正とする",
    "ビット深度と色種の組み合わせを確かめる"
  ],
  "引数": { "bytes": "デコード済みのバイト列" },
  "戻り値": { "result": "{ ok: true, value: { format: \"png\", width, height } } または失敗" },
  "エラー": {
    "invalid_png_header": "IHDR が無い、長さが不正、ビット深度と色種の組み合わせが不正",
    "invalid_dimensions": "幅または高さが 0 か上限超え（PNG は 2^31-1 まで）"
  }
}
*/
function readPng(bytes) {
  // IHDR チャンクは 8（シグネチャ）+ 8（長さと型）+ 13（本体）の先頭 33 バイトに収まる
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return fail("invalid_png_header");
  }
  // 最初のチャンクの長さは 13、型は IHDR でなければならない
  const chunkLength = bytes.readUInt32BE(8);
  const chunkType = bytes.subarray(12, 16).toString("ascii");
  if (chunkLength !== 13 || chunkType !== "IHDR") {
    return fail("invalid_png_header");
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];

  // ビット深度と色種の組み合わせが仕様にあるかを見る
  const allowed = Object.prototype.hasOwnProperty.call(PNG_ALLOWED_BIT_DEPTHS, colorType)
    ? PNG_ALLOWED_BIT_DEPTHS[colorType]
    : undefined;
  if (!allowed || !allowed.includes(bitDepth)) {
    return fail("invalid_png_header");
  }
  // 寸法は 1 以上、表現上限以下でなければならない
  if (width < 1 || height < 1 || width > MAX_PNG_DIMENSION || height > MAX_PNG_DIMENSION) {
    return fail("invalid_dimensions");
  }
  return { ok: true, value: { format: "png", width, height } };
}

/*
{
  "責務": { "isSofMarker": "マーカー番号が寸法を持つ SOF かを判定する" },
  "処理": [ "0xC0〜0xCF のうち DHT（0xC4）・JPG（0xC8）・DAC（0xCC）を除く" ],
  "引数": { "marker": "マーカーの番号（0xFF の次のバイト）" },
  "戻り値": { "result": "SOF なら true" }
}
*/
function isSofMarker(marker) {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/*
{
  "責務": { "readJpeg": "JPEG のマーカーを順に辿り、SOF から寸法を読む" },
  "処理": [
    "SOI（FF D8）を確かめる",
    "マーカーを順に辿り、長さを持つセグメントは長さ分だけ飛ばす",
    "SOF に着いたら精度の次の高さ・幅を読む",
    "SOS か EOI に先に着いたら SOF 無しとする"
  ],
  "引数": { "bytes": "デコード済みのバイト列" },
  "戻り値": { "result": "{ ok: true, value: { format: \"jpeg\", width, height } } または失敗" },
  "エラー": {
    "invalid_jpeg_marker": "セグメントの先頭が FF でない、または長さが不正",
    "jpeg_sof_not_found": "SOF に届く前に終わった",
    "invalid_dimensions": "幅または高さが 0 か上限超え"
  }
}
*/
function readJpeg(bytes) {
  const length = bytes.length;
  // 位置 p はマーカーの先頭（FF）を指す。SOI の次から始める
  let p = 2;
  while (p < length) {
    if (bytes[p] !== 0xff) {
      return fail("invalid_jpeg_marker");
    }
    // FF の詰め物（連続する FF）を読み飛ばして番号を得る
    let q = p + 1;
    while (q < length && bytes[q] === 0xff) q++;
    if (q >= length) break;
    const marker = bytes[q];

    // 長さを持たないマーカー（SOI・TEM・RSTn）はここで次へ進む
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p = q + 1;
      continue;
    }
    // SOS か EOI に達したら、画像データに入ったので SOF は無いとみなす
    if (marker === 0xd9 || marker === 0xda) break;

    // ここから長さ 2 バイトを読む
    if (q + 2 >= length) break;
    const segmentLength = bytes.readUInt16BE(q + 1);
    if (segmentLength < 2) {
      return fail("invalid_jpeg_marker");
    }

    if (isSofMarker(marker)) {
      // SOF の本体は 精度（1）・高さ（2）・幅（2）の順で、長さは 8 以上が必要
      if (segmentLength < 8 || q + 8 > length) {
        return fail("invalid_jpeg_marker");
      }
      const height = bytes.readUInt16BE(q + 4);
      const width = bytes.readUInt16BE(q + 6);
      if (width < 1 || height < 1) {
        return fail("invalid_dimensions");
      }
      return { ok: true, value: { format: "jpeg", width, height } };
    }

    // 寸法と関係の無いセグメントは長さ分だけ進める
    p = q + 1 + segmentLength;
  }
  return fail("jpeg_sof_not_found");
}

/*
{
  "責務": { "detectFormat": "先頭バイトから形式を判定し、寸法を読む" },
  "処理": [ "PNG のシグネチャなら readPng、FF D8 FF なら readJpeg に渡す", "どちらでもなければ unsupported_format" ],
  "引数": { "bytes": "デコード済みのバイト列" },
  "戻り値": { "result": "{ ok: true, value: { format, width, height } } または失敗" },
  "エラー": { "unsupported_format": "PNG でも JPEG でもない" }
}
*/
function detectFormat(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return readPng(bytes);
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return readJpeg(bytes);
  }
  return fail("unsupported_format");
}

/*
{
  "責務": { "isMimeMismatch": "宣言 MIME と実際の形式が食い違うかを判定する" },
  "処理": [
    "MIME のパラメータ（; charset など）を除き、小文字にする",
    "空または application/octet-stream は宣言無しとみなし、食い違いなし",
    "対応表で形式名に変換し、実際の形式と比べる。表に無い MIME は食い違いとする"
  ],
  "引数": {
    "mime": "宣言された MIME 文字列（省略可）",
    "format": "実際に判定した形式名（png / jpeg）"
  },
  "戻り値": { "result": "食い違いがあれば true" },
  "補足": [ "mime が文字列でない場合の検査は呼び出し側で行う" ]
}
*/
function isMimeMismatch(mime, format) {
  if (typeof mime !== "string") return false;
  const normalized = mime.split(";")[0].trim().toLowerCase();
  if (GENERIC_MIME.has(normalized)) return false;
  const declared = Object.prototype.hasOwnProperty.call(MIME_FORMAT, normalized)
    ? MIME_FORMAT[normalized]
    : "other";
  return declared !== format;
}

/*
{
  "責務": "描画結果の画像データの先頭から形式と寸法を取り出し、mime との食い違いを付ける（純粋関数）",
  "処理": [
    "inputs がオブジェクトでなければ invalid_input にする",
    "max_base64_length を検査し、既定値（50MiB 相当）を補う",
    "data_base64 の有無・長さ上限・形式を検査する",
    "base64 をバイト列にして形式を正しく検査し、形式を判定して寸法を読む",
    "mime が文字列なら形式との食い違いを判定する"
  ],
  "引数": {
    "inputs": "{ data_base64: base64 文字列, mime: 宣言 MIME（省略可）, max_base64_length: 上限の文字数（省略可、正の整数）}"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { format: \"png\" | \"jpeg\", width, height, mismatch } }。失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "invalid_max_length": "max_base64_length が正の整数でない",
    "missing_data_base64": "data_base64 が無い、または文字列でない",
    "empty_data_base64": "data_base64 が空文字列",
    "capture_too_large": "data_base64 の長さが上限を超える",
    "invalid_base64": "base64 の形式が不正",
    "invalid_mime": "mime が文字列でない",
    "unsupported_format": "PNG でも JPEG でもない",
    "invalid_png_header": "PNG の IHDR が不正",
    "invalid_jpeg_marker": "JPEG のマーカーが不正",
    "jpeg_sof_not_found": "JPEG の SOF に届かない",
    "invalid_dimensions": "寸法が 0 か上限超え"
  },
  "補足": [ "ピクセルの復号はしない", "mime が無い・空・application/octet-stream の時は mismatch を false にする" ]
}
*/
export function inspectCapture(inputs) {
  // 入力がオブジェクトでなければ検査できない
  if (inputs === null || typeof inputs !== "object") {
    return fail("invalid_input");
  }

  // 上限は省略時に既定値を使い、指定時は正の整数であることを確かめる
  const maxLength = inputs.max_base64_length === undefined ? DEFAULT_MAX_BASE64_LENGTH : inputs.max_base64_length;
  if (!Number.isInteger(maxLength) || maxLength <= 0) {
    return fail("invalid_max_length");
  }

  const data = inputs.data_base64;
  if (typeof data !== "string") {
    return fail("missing_data_base64");
  }
  if (data.length === 0) {
    return fail("empty_data_base64");
  }
  // 上限判定は復号より前に行い、大きな入力を扱わない
  if (data.length > maxLength) {
    return fail("capture_too_large");
  }
  if (inputs.mime !== undefined && inputs.mime !== null && typeof inputs.mime !== "string") {
    return fail("invalid_mime");
  }

  // 先頭の判定に必要な部分を含め、全体をバイト列にする（ピクセルは復号しない）
  const bytes = Buffer.from(data, "base64");
  if (!isCanonicalBase64(data, bytes)) {
    return fail("invalid_base64");
  }
  const detected = detectFormat(bytes);
  if (!detected.ok) return detected;

  const { format, width, height } = detected.value;
  const mismatch = isMimeMismatch(inputs.mime, format);
  return { ok: true, value: { format, width, height, mismatch } };
}
