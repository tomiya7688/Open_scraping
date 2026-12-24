/*
{
  "責務": "出力レコードの来歴（出典URL・取得時刻・取得元fetchId）が取得記録と整合しているかを検査する純粋関数",
  "処理": "レコードidの重複、sourceUrlに対するfetchIdの欠落、fetchIdの不明、取得URLの不一致、取得時刻の不一致、不正な取得時刻を順に検査し、問題の一覧を返す。外部I/Oや状態の書換えは行わない",
  "引数": "input: { records: [{ id: string, sourceUrl?: string, fetchedAt?: string(ISO 8601), fetchId?: string }], fetches: [{ id: string, url: string, fetchedAt: string(ISO 8601) }] }",
  "戻り値": "{ ok: 問題が無ければtrue, issues: [{ recordId: string, code: string }] } 。不正入力は { ok: false, reason: \"invalid_input\" }",
  "エラー": "例外は投げない。配列でない、要素がオブジェクトでない、必須文字列が不正な場合は invalid_input を返す",
  "補足": "問題コードは duplicate_record_id, missing_fetch_id, unknown_fetch, url_mismatch, time_mismatch, invalid_time の6種。URLは末尾のスラッシュだけの違いを同一とみなす"
}
*/
export function checkProvenanceConsistency(input) {
  try {
    // 入力の形を先に検証し、不正なら例外を使わず理由を返す
    if (input === null || typeof input !== "object") {
      return { ok: false, reason: "invalid_input" };
    }
    const { records, fetches } = input;
    if (!Array.isArray(records) || !Array.isArray(fetches)) {
      return { ok: false, reason: "invalid_input" };
    }

    // 取得記録をidで引けるように索引化する（同じidは先勝ち）
    const fetchById = new Map();
    for (const fetch of fetches) {
      if (!isObject(fetch) || typeof fetch.id !== "string" || typeof fetch.url !== "string" || typeof fetch.fetchedAt !== "string") {
        return { ok: false, reason: "invalid_input" };
      }
      if (!fetchById.has(fetch.id)) {
        fetchById.set(fetch.id, fetch);
      }
    }

    const issues = [];
    const seenRecordIds = new Set();

    for (const record of records) {
      if (!isObject(record) || typeof record.id !== "string") {
        return { ok: false, reason: "invalid_input" };
      }
      if (!isOptionalString(record.sourceUrl) || !isOptionalString(record.fetchedAt) || !isOptionalString(record.fetchId)) {
        return { ok: false, reason: "invalid_input" };
      }

      const recordId = record.id;

      // 1. レコードidの重複（2件目以降ごとに1件の問題を出す）
      if (seenRecordIds.has(recordId)) {
        issues.push({ recordId, code: "duplicate_record_id" });
      } else {
        seenRecordIds.add(recordId);
      }

      const sourceUrl = isAbsent(record.sourceUrl) ? null : record.sourceUrl;
      const fetchId = isAbsent(record.fetchId) ? null : record.fetchId;
      const fetchedAt = isAbsent(record.fetchedAt) ? null : record.fetchedAt;

      // 2. 出典URLがあるのに取得idが無い
      if (sourceUrl !== null && fetchId === null) {
        issues.push({ recordId, code: "missing_fetch_id" });
        continue;
      }
      if (fetchId === null) {
        continue;
      }

      // 3. 取得idが取得記録に無い
      const fetch = fetchById.get(fetchId);
      if (fetch === undefined) {
        issues.push({ recordId, code: "unknown_fetch" });
        continue;
      }

      // 4. 出典URLと取得URLの不一致（末尾スラッシュの違いは同一扱い）
      if (sourceUrl !== null && stripTrailingSlashes(sourceUrl) !== stripTrailingSlashes(fetch.url)) {
        issues.push({ recordId, code: "url_mismatch" });
      }

      // 5・6. 取得時刻の検査（不正な時刻は invalid_time、正しい時刻同士の差は time_mismatch）
      if (fetchedAt !== null) {
        const recordTime = Date.parse(fetchedAt);
        if (Number.isNaN(recordTime)) {
          issues.push({ recordId, code: "invalid_time" });
        } else {
          const fetchTime = Date.parse(fetch.fetchedAt);
          // 取得記録側の時刻が不正な場合は比較できないため、time_mismatch は出さない
          if (!Number.isNaN(fetchTime) && recordTime !== fetchTime) {
            issues.push({ recordId, code: "time_mismatch" });
          }
        }
      }
    }

    return { ok: issues.length === 0, issues };
  } catch {
    // 想定外の例外も呼び出し側へ投げず、不正入力として返す
    return { ok: false, reason: "invalid_input" };
  }
}

/*
{
  "責務": "値がオブジェクト（配列でないnon-null）かを判定する内部補助",
  "処理": "typeof と null・配列の除外で判定する",
  "引数": "value: 任意の値",
  "戻り値": "オブジェクトならtrue、それ以外はfalse"
}
*/
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": "任意項目が未指定（undefined・null・空文字）かを判定する内部補助",
  "処理": "未指定の値を判定する",
  "引数": "value: 任意項目の値",
  "戻り値": "未指定ならtrue、それ以外はfalse"
}
*/
function isAbsent(value) {
  return value === undefined || value === null || value === "";
}

/*
{
  "責務": "任意項目が未指定、または文字列であることを判定する内部補助",
  "処理": "未指定はtrue、文字列はtrue、それ以外はfalseを返す",
  "引数": "value: 任意項目の値",
  "戻り値": "許容される値ならtrue、それ以外はfalse"
}
*/
function isOptionalString(value) {
  return isAbsent(value) || typeof value === "string";
}

/*
{
  "責務": "URL文字列の末尾スラッシュを取り除く内部補助",
  "処理": "末尾に連続する '/' を全て削除する。他の部分は変更しない",
  "引数": "url: 文字列のURL",
  "戻り値": "末尾スラッシュを除いた文字列"
}
*/
function stripTrailingSlashes(url) {
  return url.replace(/\/+$/, "");
}
