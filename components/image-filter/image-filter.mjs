/*
{
  "責務": "画像メタデータ（幅・高さ・形式・バイト数・pHash）による条件一致と類似度の判定。画像のデコードは行わない",
  "処理": "項目を入力順に走査し、メタデータの妥当性、最小サイズ、許可形式、最大バイト数の順に判定する。判定を通過した項目のうち pHash を持つものとの比較でハミング距離が閾値以下なら近似重複として除外する。先に残った項目が代表となる",
  "引数": "items: { id, width, height, format, bytes, perceptualHash? } の配列。options: { minWidth?, minHeight?, allowedFormats?, maxBytes?, maxHammingDistance? }",
  "戻り値": "{ kept: 残った項目の配列（入力順）, rejected: [{ item, reason }] }。reason は invalid_metadata / too_small / format_not_allowed / too_large / near_duplicate のいずれか"
}
*/

const DEFAULTS = Object.freeze({
  minWidth: 0,
  minHeight: 0,
  allowedFormats: null,
  maxBytes: Infinity,
  maxHammingDistance: 5
});

const HEX_PATTERN = /^[0-9a-fA-F]+$/;

/*
{
  "責務": "呼び出し側の options を既定値と合わせ、型と範囲を検査する",
  "処理": "未指定の項目を既定値で埋め、数値・配列・閾値の型と範囲が不正なら TypeError を投げる（プログラムの誤用として扱う）",
  "引数": "options: オブジェクト、または undefined",
  "戻り値": "既定値を補った options オブジェクト"
}
*/
function normalizeOptions(options) {
  const opt = { ...DEFAULTS, ...(options ?? {}) };
  for (const key of ["minWidth", "minHeight"]) {
    if (!Number.isFinite(opt[key]) || opt[key] < 0) {
      throw new TypeError(`${key} は 0 以上の有限数である必要があります`);
    }
  }
  if (!(opt.maxBytes === Infinity || (Number.isFinite(opt.maxBytes) && opt.maxBytes >= 0))) {
    throw new TypeError("maxBytes は 0 以上の有限数か Infinity である必要があります");
  }
  if (!Number.isInteger(opt.maxHammingDistance) || opt.maxHammingDistance < 0) {
    throw new TypeError("maxHammingDistance は 0 以上の整数である必要があります");
  }
  if (opt.allowedFormats !== null) {
    if (!Array.isArray(opt.allowedFormats) || opt.allowedFormats.some((f) => typeof f !== "string")) {
      throw new TypeError("allowedFormats は文字列の配列か null である必要があります");
    }
    // 大文字小文字を区別しないため小文字に揃える
    opt.allowedFormats = opt.allowedFormats.map((f) => f.toLowerCase());
  }
  return opt;
}

/*
{
  "責務": "項目のメタデータが判定可能な形になっているかを検査する",
  "処理": "id は文字列か数値、width と height は正の整数、format は空でない文字列、bytes は 0 以上の有限数、perceptualHash は指定時のみ空でない16進文字列であることを確認する",
  "引数": "item: 検査対象の項目（任意の値）",
  "戻り値": "妥当なら true、不正なら false"
}
*/
function isValidMetadata(item) {
  if (item === null || typeof item !== "object") return false;
  if (typeof item.id !== "string" && typeof item.id !== "number") return false;
  if (!Number.isInteger(item.width) || item.width <= 0) return false;
  if (!Number.isInteger(item.height) || item.height <= 0) return false;
  if (typeof item.format !== "string" || item.format.length === 0) return false;
  if (!Number.isFinite(item.bytes) || item.bytes < 0) return false;
  if (item.perceptualHash !== undefined) {
    const h = item.perceptualHash;
    if (typeof h !== "string" || h.length === 0 || !HEX_PATTERN.test(h)) return false;
  }
  return true;
}

/*
{
  "責務": "2つの pHash 間のハミング距離を求める",
  "処理": "両方の16進文字列を1桁ずつ4ビットの値に直し、異なるビット数を数える。桁数が異なる場合は比較できないため null を返す",
  "引数": "a: 16進文字列, b: 16進文字列",
  "戻り値": "ハミング距離（整数）。比較できない場合は null"
}
*/
function hammingDistance(a, b) {
  if (a.length !== b.length) return null;
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    // 4ビットの立っている数を数える
    while (x) {
      distance += x & 1;
      x >>= 1;
    }
  }
  return distance;
}

/*
{
  "責務": "画像メタデータを条件と近似重複で判定し、残す項目と除外理由を返す",
  "処理": "入力順に各項目を検査する。不正メタデータ、最小幅・高さ未満、許可外形式、最大バイト数超過の順に除外する。通過した項目は残す候補とし、既に残った項目と pHash のハミング距離が閾値以下なら near_duplicate として除外する。pHash が片方にでもない場合は近似比較しない",
  "引数": "items: 画像メタデータの配列。options: 判定条件（省略可。既定値は normalizeOptions を参照）",
  "戻り値": "{ kept: 残した項目の配列（入力順）, rejected: [{ item, reason }] }。件数は入力件数と一致する"
}
*/
export function filterImages(items, options) {
  const opt = normalizeOptions(options);
  const result = { kept: [], rejected: [] };
  if (!Array.isArray(items)) {
    throw new TypeError("items は配列である必要があります");
  }
  for (const item of items) {
    if (!isValidMetadata(item)) {
      result.rejected.push({ item, reason: "invalid_metadata" });
      continue;
    }
    if (item.width < opt.minWidth || item.height < opt.minHeight) {
      result.rejected.push({ item, reason: "too_small" });
      continue;
    }
    if (opt.allowedFormats !== null && !opt.allowedFormats.includes(item.format.toLowerCase())) {
      result.rejected.push({ item, reason: "format_not_allowed" });
      continue;
    }
    if (item.bytes > opt.maxBytes) {
      result.rejected.push({ item, reason: "too_large" });
      continue;
    }
    // 残した項目のうち pHash が比較できるものとの近似重複を調べる
    let nearDuplicate = false;
    if (item.perceptualHash !== undefined) {
      nearDuplicate = result.kept.some((kept) => {
        if (kept.perceptualHash === undefined) return false;
        const d = hammingDistance(item.perceptualHash, kept.perceptualHash);
        return d !== null && d <= opt.maxHammingDistance;
      });
    }
    if (nearDuplicate) {
      result.rejected.push({ item, reason: "near_duplicate" });
      continue;
    }
    result.kept.push(item);
  }
  return result;
}

/*
{
  "責務": "期待して残すべき項目が誤って除外された割合（誤除外率）を測る",
  "処理": "期待 id の重複を除いた集合を作り、results.kept に含まれない id を誤除外として数える。期待件数が0なら率は0とする",
  "引数": "results: filterImages の戻り値。expectedKeepIds: 残すべき項目の id の配列",
  "戻り値": "{ falseRejectRate: 誤除外件数 / 期待件数（0〜1）, falseRejects: 誤除外された id の配列（期待順）}"
}
*/
export function measureFalseRejects(results, expectedKeepIds) {
  if (!Array.isArray(expectedKeepIds)) {
    throw new TypeError("expectedKeepIds は配列である必要があります");
  }
  const expected = [...new Set(expectedKeepIds)];
  const keptIds = new Set((results?.kept ?? []).map((item) => item.id));
  const falseRejects = expected.filter((id) => !keptIds.has(id));
  const falseRejectRate = expected.length === 0 ? 0 : falseRejects.length / expected.length;
  return { falseRejectRate, falseRejects };
}
