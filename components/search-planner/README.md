# search-planner

検索計画の純粋関数です（Issue #32）。

- `allocateEqualShares({ total, sources, weights? })`: 選択された検索先へ件数を配分します。余りは入力順に1件ずつ配り、合計は必ず total と一致します。不正入力は `{ ok:false, reason }` を返します。
- `makeProfile({ name, sources, perSourceLimit? })`: 簡単なプロファイル設定を作ります。

テスト: `node --test components/search-planner/test/search-planner.test.mjs`
