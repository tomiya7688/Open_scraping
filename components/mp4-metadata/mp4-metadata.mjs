// 再帰して中身を読む箱の深さの上限。moov > trak > tkhd の 3 段を十分に超え、暴走（スタック溢れ）を防ぐ。
const MAX_BOX_DEPTH = 8;
// 中身の子箱を再帰して読む箱の型（それ以外は中身を読まず、サイズだけで読み飛ばす）
const CONTAINER_TYPES = new Set(["moov", "trak"]);
// 失敗理由の一覧（worker が reason としてそのまま返す）
const REASON = {
  INPUT_NOT_BYTES: "input_not_bytes",
  EMPTY_INPUT: "empty_input",
  TRUNCATED_BOX_HEADER: "truncated_box_header",
  INVALID_BOX_SIZE: "invalid_box_size",
  BOX_OUT_OF_RANGE: "box_out_of_range",
  BOX_NESTING_TOO_DEEP: "box_nesting_too_deep",
  UNSUPPORTED_BOX_VERSION: "unsupported_box_version",
  INVALID_FTYP: "invalid_ftyp",
  INVALID_MVHD: "invalid_mvhd",
  INVALID_TKHD: "invalid_tkhd",
  INVALID_TIMESCALE: "invalid_timescale"
};

/*
{
  "責務": { "readFourCC": "4 バイトの箱の型や brand を ASCII の文字列にする" },
  "処理": [ "offset から 4 バイトを取り出す", "1 バイトずつ文字コードとして連結する" ],
  "引数": {
    "bytes": "入力のバイト列",
    "offset": "4 文字の先頭位置"
  },
  "戻り値": { "text": "4 文字の文字列" }
}
*/
function readFourCC(bytes, offset) {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/*
{
  "責務": { "readBoxHeader": "位置 offset にある箱のヘッダーを読み、箱の範囲を決める" },
  "処理": [
    "32bit のサイズと型を読む",
    "サイズが 1 なら 64bit の largesize を読む",
    "サイズが 0 なら親の終端までを箱とみなす",
    "uuid 型は 16 バイトの拡張型を含むヘッダーとして扱う",
    "箱が親の範囲（limit）を超える、またはヘッダーが箱に収まらない場合は失敗にする"
  ],
  "引数": {
    "view": "入力の DataView",
    "bytes": "入力のバイト列",
    "offset": "箱の先頭位置",
    "limit": "親の終端位置（この位置より先は読まない）"
  },
  "戻り値": {
    "ok": "成功なら true",
    "box": "{ type, bodyStart, boxEnd }。bodyStart は中身の先頭、boxEnd は箱の終端",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "truncated_box_header": "ヘッダーの途中で範囲が終わる",
    "invalid_box_size": "サイズがヘッダー長より小さい",
    "box_out_of_range": "箱が親の範囲を超える"
  },
  "補足": [ "largesize は BigInt で比べ、Number への変換は範囲内が確定してから行う" ]
}
*/
function readBoxHeader(view, bytes, offset, limit) {
  const available = limit - offset;
  if (available < 8) return { ok: false, reason: REASON.TRUNCATED_BOX_HEADER };

  const size32 = view.getUint32(offset);
  const type = readFourCC(bytes, offset + 4);
  let headerSize = 8;
  let boxSize;

  if (size32 === 1) {
    // 64bit の largesize を使う。ヘッダーは 16 バイト
    if (available < 16) return { ok: false, reason: REASON.TRUNCATED_BOX_HEADER };
    const largeSize = view.getBigUint64(offset + 8);
    if (largeSize < 16n) return { ok: false, reason: REASON.INVALID_BOX_SIZE };
    if (largeSize > BigInt(available)) return { ok: false, reason: REASON.BOX_OUT_OF_RANGE };
    headerSize = 16;
    boxSize = Number(largeSize);
  } else if (size32 === 0) {
    // 0 は「親の終端まで」を意味する
    boxSize = available;
  } else {
    if (size32 < 8) return { ok: false, reason: REASON.INVALID_BOX_SIZE };
    boxSize = size32;
  }

  if (boxSize > available) return { ok: false, reason: REASON.BOX_OUT_OF_RANGE };
  // uuid 型は 16 バイトの拡張型を持つ
  if (type === "uuid") headerSize += 16;
  if (boxSize < headerSize) return { ok: false, reason: REASON.INVALID_BOX_SIZE };

  return { ok: true, box: { type, bodyStart: offset + headerSize, boxEnd: offset + boxSize } };
}

/*
{
  "責務": { "walkBoxes": "範囲内の箱を先頭から順に読み、必要な箱を平らな一覧に集める" },
  "処理": [
    "offset から limit まで箱のヘッダーを順に読む",
    "各箱を { type, parent, bodyStart, boxEnd } として一覧に入れる",
    "CONTAINER_TYPES の箱は中身を再帰して読む",
    "中身の本体（mdat など）は読まず、箱の終端へ飛ばす"
  ],
  "引数": {
    "view": "入力の DataView",
    "bytes": "入力のバイト列",
    "offset": "読み始める位置",
    "limit": "読む範囲の終端",
    "parent": "親の箱の型（トップレベルは null）",
    "depth": "再帰の深さ（トップレベルは 0）",
    "out": "集めた箱を入れる配列（破壊的に追加する）"
  },
  "戻り値": {
    "ok": "成功なら true",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "box_nesting_too_deep": "再帰の深さが MAX_BOX_DEPTH を超えた"
  },
  "補足": [ "各箱は 8 バイト以上進むため、範囲外へ出ることも無限ループすることもない" ]
}
*/
function walkBoxes(view, bytes, offset, limit, parent, depth, out) {
  if (depth > MAX_BOX_DEPTH) return { ok: false, reason: REASON.BOX_NESTING_TOO_DEEP };

  let pos = offset;
  while (pos < limit) {
    const header = readBoxHeader(view, bytes, pos, limit);
    if (!header.ok) return header;
    const { type, bodyStart, boxEnd } = header.box;
    out.push({ type, parent, bodyStart, boxEnd });

    // 子箱を持つ箱だけ中身を読む。範囲は箱の終端までに限る
    if (CONTAINER_TYPES.has(type)) {
      const child = walkBoxes(view, bytes, bodyStart, boxEnd, type, depth + 1, out);
      if (!child.ok) return child;
    }
    pos = boxEnd;
  }
  return { ok: true };
}

/*
{
  "責務": { "parseFtyp": "ftyp の中身から brand の一覧を取り出す" },
  "処理": [
    "major_brand と minor_version の 8 バイトを確認する",
    "minor_version（4 バイト）を飛ばし、残りを 4 バイトずつ compatible brand として読む",
    "major_brand を先頭にして重複を除く"
  ],
  "引数": {
    "bytes": "入力のバイト列",
    "box": "{ bodyStart, boxEnd } の ftyp 箱"
  },
  "戻り値": {
    "ok": "成功なら true",
    "brands": "brand の文字列の配列",
    "reason": "失敗時の理由"
  },
  "エラー": { "invalid_ftyp": "中身が 8 バイト未満、または 4 バイト単位になっていない" }
}
*/
function parseFtyp(bytes, box) {
  const length = box.boxEnd - box.bodyStart;
  if (length < 8 || (length - 8) % 4 !== 0) return { ok: false, reason: REASON.INVALID_FTYP };

  const brands = [];
  // major_brand（先頭 4 バイト）と compatible brand（minor_version の後の 4 バイトごと）を順に集める
  const brandOffsets = [box.bodyStart];
  for (let pos = box.bodyStart + 8; pos < box.boxEnd; pos += 4) brandOffsets.push(pos);
  for (const pos of brandOffsets) {
    const brand = readFourCC(bytes, pos);
    // 同じ brand は 1 回だけ残す（major_brand が先頭）
    if (!brands.includes(brand)) brands.push(brand);
  }
  return { ok: true, brands };
}

/*
{
  "責務": { "parseMvhd": "mvhd から timescale と duration を取り出し、秒数を求める" },
  "処理": [
    "version 0 は 32bit の timescale と duration を、version 1 は 64bit の duration を読む",
    "timescale が 0 なら失敗にする",
    "duration を timescale で割って秒数にする"
  ],
  "引数": {
    "view": "入力の DataView",
    "box": "{ bodyStart, boxEnd } の mvhd 箱"
  },
  "戻り値": {
    "ok": "成功なら true",
    "duration_seconds": "秒数（number）",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "unsupported_box_version": "version が 0 でも 1 でもない",
    "invalid_mvhd": "中身が必要な長さに足りない",
    "invalid_timescale": "timescale が 0"
  },
  "補足": [ "duration が 2^53 を超える場合は number の精度が落ちる" ]
}
*/
function parseMvhd(view, box) {
  const length = box.boxEnd - box.bodyStart;
  const version = view.getUint8(box.bodyStart);
  let timescale;
  let duration;
  if (version === 0) {
    // version/flags(4) + creation(4) + modification(4) + timescale(4) + duration(4)
    if (length < 20) return { ok: false, reason: REASON.INVALID_MVHD };
    timescale = view.getUint32(box.bodyStart + 12);
    duration = BigInt(view.getUint32(box.bodyStart + 16));
  } else if (version === 1) {
    // version/flags(4) + creation(8) + modification(8) + timescale(4) + duration(8)
    if (length < 32) return { ok: false, reason: REASON.INVALID_MVHD };
    timescale = view.getUint32(box.bodyStart + 20);
    duration = view.getBigUint64(box.bodyStart + 24);
  } else {
    return { ok: false, reason: REASON.UNSUPPORTED_BOX_VERSION };
  }
  if (timescale === 0) return { ok: false, reason: REASON.INVALID_TIMESCALE };
  return { ok: true, duration_seconds: Number(duration) / timescale };
}

/*
{
  "責務": { "parseTkhd": "tkhd から映像の幅と高さ（整数部分）を取り出す" },
  "処理": [
    "version 0 と 1 で width/height の位置を切り替える",
    "16.16 固定小数点の整数部分（上位 16bit）を取り出す"
  ],
  "引数": {
    "view": "入力の DataView",
    "box": "{ bodyStart, boxEnd } の tkhd 箱"
  },
  "戻り値": {
    "ok": "成功なら true",
    "track": "{ width, height }（整数）",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "unsupported_box_version": "version が 0 でも 1 でもない",
    "invalid_tkhd": "中身が必要な長さに足りない"
  },
  "補足": [ "小数部分は切り捨てる。音声トラックなど幅が 0 のものもそのまま返す" ]
}
*/
function parseTkhd(view, box) {
  const length = box.boxEnd - box.bodyStart;
  const version = view.getUint8(box.bodyStart);
  let widthOffset;
  if (version === 0) {
    // width は body の 76、height は 80 から。body 全体は 84 バイト
    if (length < 84) return { ok: false, reason: REASON.INVALID_TKHD };
    widthOffset = 76;
  } else if (version === 1) {
    // width は body の 88、height は 92 から。body 全体は 96 バイト
    if (length < 96) return { ok: false, reason: REASON.INVALID_TKHD };
    widthOffset = 88;
  } else {
    return { ok: false, reason: REASON.UNSUPPORTED_BOX_VERSION };
  }
  const width = view.getUint32(box.bodyStart + widthOffset) >>> 16;
  const height = view.getUint32(box.bodyStart + widthOffset + 4) >>> 16;
  return { ok: true, track: { width, height } };
}

/*
{
  "責務": { "readMp4Metadata": "MP4 のバイト列から brand・秒数・トラックの幅と高さを読む" },
  "処理": [
    "入力が Uint8Array で空でないか確認する",
    "トップレベルの箱を範囲内だけで順に読み、moov と trak の中身も読む",
    "最初の ftyp から brand を取り出す",
    "最初の moov/mvhd から秒数を求める（無ければ null）",
    "trak/tkhd をすべて順に読み、幅と高さの一覧にする",
    "映像・音声データ（mdat など）の中身は読まない"
  ],
  "引数": { "bytes": "MP4 のバイト列（Uint8Array）。ファイル全体でなくてもよい" },
  "戻り値": {
    "ok": "成功なら true",
    "metadata": "{ brands: string[], duration_seconds: number | null, tracks: [{ width, height }] }",
    "reason": "失敗時の理由"
  },
  "エラー": {
    "input_not_bytes": "入力が Uint8Array でない",
    "empty_input": "入力が空",
    "truncated_box_header": "箱のヘッダーの途中で入力が終わる",
    "invalid_box_size": "箱のサイズがヘッダー長より小さい",
    "box_out_of_range": "箱のサイズが親の範囲（入力の終端を含む）を超える"
  },
  "補足": [
    "ftyp や moov が無くても、箱として読めれば成功にする（brands は空、duration_seconds は null、tracks は空）",
    "読み取った範囲は入力の範囲に限る。足りない場合は失敗にする"
  ]
}
*/
export function readMp4Metadata(bytes) {
  if (!(bytes instanceof Uint8Array)) return { ok: false, reason: REASON.INPUT_NOT_BYTES };
  if (bytes.byteLength === 0) return { ok: false, reason: REASON.EMPTY_INPUT };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes = [];
  const walked = walkBoxes(view, bytes, 0, bytes.byteLength, null, 0, boxes);
  if (!walked.ok) return walked;

  let brands = [];
  let durationSeconds = null;
  const tracks = [];
  let ftypSeen = false;
  let mvhdSeen = false;

  for (const box of boxes) {
    // トップレベルの最初の ftyp だけを使う
    if (box.parent === null && box.type === "ftyp" && !ftypSeen) {
      ftypSeen = true;
      const ftyp = parseFtyp(bytes, box);
      if (!ftyp.ok) return ftyp;
      brands = ftyp.brands;
    } else if (box.parent === "moov" && box.type === "mvhd" && !mvhdSeen) {
      // 最初の mvhd だけを使う
      mvhdSeen = true;
      const mvhd = parseMvhd(view, box);
      if (!mvhd.ok) return mvhd;
      durationSeconds = mvhd.duration_seconds;
    } else if (box.parent === "trak" && box.type === "tkhd") {
      const tkhd = parseTkhd(view, box);
      if (!tkhd.ok) return tkhd;
      tracks.push(tkhd.track);
    }
  }

  return { ok: true, metadata: { brands, duration_seconds: durationSeconds, tracks } };
}
