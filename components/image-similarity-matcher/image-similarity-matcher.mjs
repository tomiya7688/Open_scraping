// 画像類似度マッチャー。画像のメタ情報（幅・高さ・形式・知覚ハッシュ）同士を比べ、近いものを同一候補にまとめる。ピクセルは扱わない。

// 閾値の既定値（ハミング距離のビット数）
const DEFAULT_THRESHOLD = 8;
// ハッシュ長の既定値（ビット数）
const DEFAULT_HASH_BITS = 64;
// ハッシュ長の上限（ビット数）
const MAX_HASH_BITS = 512;
// 16進文字列だけを許す正規表現
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

/*
{
  "責務": { "isPlainObject": "値が配列でも null でもない通常のオブジェクトかを判定する" },
  "処理": [ "typeof が object であることを見る", "null と配列を除外する" ],
  "引数": { "value": "判定する任意の値" },
  "戻り値": { "result": "通常のオブジェクトなら true、それ以外は false" }
}
*/
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": { "resolveOption": "省略された引数（undefined または null）を既定値に置き換える" },
  "処理": [ "value が undefined か null なら fallback を返す", "それ以外は value をそのまま返す" ],
  "引数": {
    "value": "利用者が渡した値",
    "fallback": "既定値"
  },
  "戻り値": { "result": "解決された値" }
}
*/
function resolveOption(value, fallback) {
  return value === undefined || value === null ? fallback : value;
}

/*
{
  "責務": { "hammingDistance": "同じ長さの 16 進文字列 2 つのハミング距離（異なるビットの数）を求める" },
  "処理": [
    "各桁を 16 進として数値にする",
    "桁ごとに XOR を取り、立っているビットを数える",
    "合計を返す"
  ],
  "引数": {
    "a": "16 進文字列（呼び出し前に長さと形式を検査済みであること）",
    "b": "a と同じ長さの 16 進文字列"
  },
  "戻り値": { "result": "0 以上の整数（異なるビット数）" },
  "補足": [ "大文字と小文字は同じ値として扱う" ]
}
*/
function hammingDistance(a, b) {
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    // 桁ごとの差分ビットを数える
    let diff = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (diff > 0) {
      distance += diff & 1;
      diff >>= 1;
    }
  }
  return distance;
}

/*
{
  "責務": { "resolveOptions": "閾値とハッシュ長を既定値で補い、範囲を検査する" },
  "処理": [
    "threshold と hashBits が undefined か null なら既定値（8 と 64）にする",
    "hashBits が 4 の倍数の整数で 4 以上 512 以下かを確かめる",
    "threshold が 0 以上 hashBits 以下の整数かを確かめる"
  ],
  "引数": {
    "threshold": "類似とみなす最大のハミング距離（省略可）",
    "hashBits": "ハッシュのビット数（省略可）"
  },
  "戻り値": {
    "result": "成功時は { ok:true, threshold, hashBits }。失敗時は { ok:false, reason }"
  },
  "エラー": {
    "invalid_hash_bits": "hashBits が 4 の倍数の整数でない、または範囲外",
    "threshold_out_of_range": "threshold が 0 以上 hashBits 以下の整数でない"
  }
}
*/
function resolveOptions(threshold, hashBits) {
  const bits = resolveOption(hashBits, DEFAULT_HASH_BITS);
  if (!Number.isSafeInteger(bits) || bits < 4 || bits > MAX_HASH_BITS || bits % 4 !== 0) {
    return { ok: false, reason: "invalid_hash_bits" };
  }
  const limit = resolveOption(threshold, DEFAULT_THRESHOLD);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > bits) {
    return { ok: false, reason: "threshold_out_of_range" };
  }
  return { ok: true, threshold: limit, hashBits: bits };
}

/*
{
  "責務": { "validateImage": "画像 1 件のメタ情報とハッシュの形式を検査する" },
  "処理": [
    "オブジェクトであることを確かめる",
    "id が空でない文字列であることを確かめる",
    "width と height が 1 以上の安全な整数であることを確かめる",
    "format が空でない文字列であることを確かめる",
    "hash が 16 進文字列で、長さが hashBits の桁数（hashBits / 4）と一致することを確かめる"
  ],
  "引数": {
    "image": "検査する画像オブジェクト（{ id, width, height, format, hash }）",
    "hashBits": "期待するハッシュのビット数"
  },
  "戻り値": { "result": "問題が無ければ null。問題があれば reason 文字列" },
  "エラー": {
    "invalid_image": "オブジェクトでない、または必須項目の形式が不正",
    "invalid_hash": "hash が 16 進文字列でない",
    "hash_length_mismatch": "hash の長さが hashBits と合わない"
  }
}
*/
function validateImage(image, hashBits) {
  if (!isPlainObject(image)) return "invalid_image";
  if (typeof image.id !== "string" || image.id.length === 0) return "invalid_image";
  if (!Number.isSafeInteger(image.width) || image.width < 1) return "invalid_image";
  if (!Number.isSafeInteger(image.height) || image.height < 1) return "invalid_image";
  if (typeof image.format !== "string" || image.format.length === 0) return "invalid_image";
  if (typeof image.hash !== "string" || !HEX_PATTERN.test(image.hash)) return "invalid_hash";
  if (image.hash.length * 4 !== hashBits) return "hash_length_mismatch";
  return null;
}

/*
{
  "責務": { "matchSimilarImages": "画像のメタ情報を比べ、ハミング距離が閾値以下のものを同一候補にまとめる" },
  "処理": [
    "閾値とハッシュ長を resolveOptions で既定値に補い、範囲を検査する",
    "images が配列でなければ失敗にする（空配列は成功で空の結果）",
    "各画像を validateImage で検査し、id の重複も確かめる",
    "入力順に画像を見て、既存グループの代表ハッシュとの距離が閾値以下なら最初に合うグループへ入れる",
    "どのグループにも合わなければ新しいグループを作る",
    "グループごとの id 配列を返す"
  ],
  "引数": {
    "inputs": "{ images: [{ id, width, height, format, hash }], threshold?: 0 以上 hashBits 以下の整数, hashBits?: 4 の倍数の整数 }。threshold と hashBits は undefined か null なら既定値（8 と 64）"
  },
  "戻り値": {
    "result": "成功時は { ok:true, groups: [[id, ...], ...] }。各グループの先頭が代表で、順序は入力順。失敗時は { ok:false, reason }"
  },
  "エラー": {
    "images_not_array": "images が配列でない（null を含む）",
    "invalid_image": "画像の形式が不正",
    "invalid_hash": "hash が 16 進文字列でない",
    "hash_length_mismatch": "hash の長さが hashBits と合わない（画像同士の不一致を含む）",
    "duplicate_id": "同じ id の画像がある",
    "internal_error": "想定外の例外が起きた（例外は外へ投げない）"
  },
  "補足": [
    "類似判定はハッシュのみで行い、幅・高さ・形式は検査と出力の対象とする",
    "代表との比較で決めるため、連鎖的に別の画像へ広がらない",
    "例外は投げず、失敗は必ず { ok:false, reason } で返す"
  ]
}
*/
export function matchSimilarImages(inputs) {
  try {
    const source = isPlainObject(inputs) ? inputs : {};
    const options = resolveOptions(source.threshold, source.hashBits);
    if (options.ok === false) return options;

    const images = source.images;
    if (!Array.isArray(images)) return { ok: false, reason: "images_not_array" };

    // 先に全件を検査し、1 件でも不正なら全体を失敗にする
    const seenIds = new Set();
    for (const image of images) {
      const reason = validateImage(image, options.hashBits);
      if (reason !== null) return { ok: false, reason };
      if (seenIds.has(image.id)) return { ok: false, reason: "duplicate_id" };
      seenIds.add(image.id);
    }

    // 各グループは代表のハッシュと所属 id の一覧を持つ
    const groups = [];
    for (const image of images) {
      const target = groups.find(
        (group) => hammingDistance(group.hash, image.hash) <= options.threshold
      );
      if (target) {
        target.ids.push(image.id);
      } else {
        groups.push({ hash: image.hash, ids: [image.id] });
      }
    }

    return { ok: true, groups: groups.map((group) => group.ids) };
  } catch {
    return { ok: false, reason: "internal_error" };
  }
}
