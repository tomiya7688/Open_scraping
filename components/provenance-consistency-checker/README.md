# provenance-consistency-checker

## 要約

出力レコードの来歴（出典URL・取得時刻・取得元fetchId）が、取得記録と整合しているかを検査する純粋関数です。Node標準のみを使い、外部I/Oは行いません。Issue #84 の一部です。

## 入力

```
{
  records: [{ id: string, sourceUrl?: string, fetchedAt?: string(ISO 8601), fetchId?: string }],
  fetches: [{ id: string, url: string, fetchedAt: string(ISO 8601) }]
}
```

空文字・未指定の任意項目は「無い」とみなします。

## 戻り値

- 問題が無い場合: `{ ok: true, issues: [] }`
- 問題がある場合: `{ ok: false, issues: [{ recordId, code }] }`
- 不正入力の場合: `{ ok: false, reason: "invalid_input" }`（例外は投げません）

## 問題コード

| code | 意味 |
| --- | --- |
| `duplicate_record_id` | レコードidが重複している（2件目以降ごとに1件） |
| `missing_fetch_id` | sourceUrl があるのに fetchId が無い |
| `unknown_fetch` | fetchId が取得記録に無い |
| `url_mismatch` | 取得記録のURLと sourceUrl が違う（末尾スラッシュの違いは同一） |
| `time_mismatch` | fetchedAt が取得記録の fetchedAt と違う（時刻として比較） |
| `invalid_time` | fetchedAt が Date.parse で解釈できない |

## 補足

- 取得記録側の fetchedAt が不正な場合は時刻の比較を行わず、`time_mismatch` は出しません。
- 取得記録の id が重複している場合は、先に現れた記録を採用します。
- テストは `node --test components/provenance-consistency-checker/test/*.test.mjs` で実行します。
