// 既定の RRF 定数。スコアは 1 / (k + rank) で、k が大きいほど上位順位の差が緩やかになる。
const DEFAULT_K = 60;

/*
{
  "責務": { "normalizeUrlKey": "URL を同一判定用のキーに正規化する" },
  "処理": [
    "URL として解析できない文字列は null を返す",
    "スキームが http と https 以外は null を返す",
    "スキームとフラグメントを除き、ホスト・パス・クエリを残す",
    "パス末尾のスラッシュを除く"
  ],
  "引数": { "url": "検索エンジンが返した URL 文字列" },
  "戻り値": { "key": "正規化したキー文字列。扱えない URL は null" },
  "補足": [ "http と https は同じ URL として扱うため、キーにスキームを含めない" ]
}
*/
function normalizeUrlKey(url) {
  // URL として解析できない文字列は扱えない
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // http と https のみを対象にする
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  // パス末尾のスラッシュは同一判定で無視する（"/" だけの場合は空になる）
  const path = parsed.pathname.replace(/\/+$/, "");
  // フラグメントは含めず、スキームも含めない
  return parsed.host + path + parsed.search;
}

/*
{
  "責務": { "rankOf": "結果項目の順位を返す。rank が正の数でなければ位置から求める" },
  "処理": [
    "item.rank が正の有限数ならその値を返す",
    "そうでなければ 1 始まりの位置（index + 1）を返す"
  ],
  "引数": {
    "item": "エンジンの結果項目",
    "index": "リスト内の 0 始まりの位置"
  },
  "戻り値": { "rank": "順位（1 以上の数）" }
}
*/
function rankOf(item, index) {
  // rank が有効な数値ならそれを優先する
  if (typeof item.rank === "number" && Number.isFinite(item.rank) && item.rank > 0) {
    return item.rank;
  }
  // 無効な場合は配列内の位置を順位にする
  return index + 1;
}

/*
{
  "責務": { "mergeSearchResults": "複数検索エンジンの結果を Reciprocal Rank Fusion で 1 つに統合する" },
  "処理": [
    "lists が配列でなければ失敗する",
    "k が未指定なら 60 にし、指定されていれば正の有限数であることを確かめる",
    "各リストを順に走査し、URL を正規化できない項目は読み飛ばす",
    "同じリスト内の同一 URL は最も良い順位だけを使う",
    "URL ごとに、出現したリストの 1 / (k + rank) を合計してスコアにする",
    "同一 URL は 1 件にまとめ、出典のリスト番号を保持する",
    "スコアの降順、同点は正規化 URL キーの辞書順で並べる"
  ],
  "引数": {
    "lists": "エンジンごとの結果配列 [[{ rank, title, url, snippet }, ...], ...]",
    "options": "{ k?: 正の数（省略時 60） }"
  },
  "戻り値": {
    "ok": "成功時 true、失敗時 false",
    "merged": "成功時のみ。[{ url, title, snippet, score, sources }] の配列",
    "skipped": "成功時のみ。読み飛ばした項目数",
    "reason": "失敗時のみ。lists_not_array / list_not_array / invalid_k"
  },
  "エラー": {
    "lists_not_array": "lists が配列でない",
    "list_not_array": "lists の要素が配列でない",
    "invalid_k": "k が正の有限数でない"
  },
  "補足": [
    "title と snippet は、そのURLを最初に出現させたリストの項目の値を使う",
    "url は最初に出現した元の文字列をそのまま返す",
    "sources はリストの 0 始まりの番号を昇順・重複なしで持つ"
  ]
}
*/
export function mergeSearchResults(lists, options = {}) {
  // lists は配列でなければならない
  if (!Array.isArray(lists)) {
    return { ok: false, reason: "lists_not_array" };
  }

  // k は未指定なら既定値、指定があれば正の有限数であること
  const k = options.k === undefined ? DEFAULT_K : options.k;
  if (typeof k !== "number" || !Number.isFinite(k) || k <= 0) {
    return { ok: false, reason: "invalid_k" };
  }

  // 正規化キーごとの集計。挿入順は出現順
  const byKey = new Map();
  let skipped = 0;

  for (let listIndex = 0; listIndex < lists.length; listIndex += 1) {
    const list = lists[listIndex];
    if (!Array.isArray(list)) {
      return { ok: false, reason: "list_not_array" };
    }

    // このリスト内で、URL キーごとに最も良い順位を覚える
    const bestInList = new Map();

    list.forEach((item, index) => {
      // 項目がオブジェクトでなければ読み飛ばす
      if (item === null || typeof item !== "object" || typeof item.url !== "string") {
        skipped += 1;
        return;
      }
      const key = normalizeUrlKey(item.url.trim());
      if (key === null) {
        skipped += 1;
        return;
      }

      const rank = rankOf(item, index);
      const prev = bestInList.get(key);
      if (prev === undefined || rank < prev.rank) {
        bestInList.set(key, { rank, item });
      }
    });

    // 同じリストから来た同一 URL は 1 回だけスコアに加える
    for (const [key, { rank, item }] of bestInList) {
      let entry = byKey.get(key);
      if (entry === undefined) {
        entry = {
          url: item.url.trim(),
          title: item.title,
          snippet: item.snippet,
          score: 0,
          sources: [],
          key
        };
        byKey.set(key, entry);
      }
      entry.score += 1 / (k + rank);
      if (!entry.sources.includes(listIndex)) entry.sources.push(listIndex);
    }
  }

  // スコアの降順、同点は正規化キーの辞書順
  const merged = [...byKey.values()]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.key < b.key) return -1;
      if (a.key > b.key) return 1;
      return 0;
    })
    .map((entry) => ({
      // 内部用のキー（entry.key）は出力に含めない
      url: entry.url,
      title: entry.title,
      snippet: entry.snippet,
      score: entry.score,
      sources: [...entry.sources].sort((x, y) => x - y)
    }));

  return { ok: true, merged, skipped };
}
