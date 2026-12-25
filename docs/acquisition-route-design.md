# 取得経路の capability・失敗理由・fallback の接続設計

- 対象: Issue #69（取得経路の capability・失敗理由・fallback 選択の統一）
- 状態: 接続済み（packages/host/src/acquisition-fetch.ts）。runFlow からはまだ呼ばない（第42節）
- 最終確認日: 2026-12-24
- 関連: [取得経路の設計（components.md 第33節）](components.md)、[取得の1回の流れと再試行（components.md 第35節）](components.md)、[取得の恒久失敗とジャーナル記録（components.md 第37節）](components.md)

## 要約

core には、取得経路を要求 capability で選ぶ `selectRoute` と、失敗理由を記録して blocked の累計で経路を無効化する `recordFailure` が実装済みです。host の `fetchWithRetry` は、接続と再試行まで実装済みです。ただし、経路の選択と host の取得処理はまだ繋がっていません。

この文書は、取得段が経路を選び、失敗を core の失敗理由へ写し、fallback へ進み、ジャーナルへ記録するまでの接続方法を決めます。経路の選択ロジック自体は変えません。

主な決定は次のとおりです。

- host の失敗理由を、core の4種（timeout・blocked・http_error・other）へ写す規則を、取得段の中に1つの純粋な関数として置きます。
- blocked は HTTP 403 と 451 だけに割り当てます。
- 許可判定の拒否は、経路の失敗として記録しません。
- 1回の取得で、同じ経路は最大1回しか試しません。
- ジャーナルには、取得段1件につき開始と終了の2件だけを書きます。経路ごとの失敗は、終了記録の要約に入れます。

## 1. 目的

取得段は、要求された capability を満たす経路を選び、その経路で1回の取得を行います。経路が失敗したら、次の候補へ fallback します。失敗の理由と経路の無効化は、実行の記録として残ります。

この設計の目的は次の3点です。

1. 経路の選択と失敗の扱いを、core の既存の関数だけで決められるようにします。
2. host の失敗理由（接続・交換・HTTP ステータス）を、経路の失敗理由の4種へ統一して写します。
3. 第37節のジャーナルの決定（途中の失敗は書かない）と矛盾しない形で、経路の失敗を記録します。

## 2. 現状

| 部分 | 状態 | 場所 |
| --- | --- | --- |
| 経路の選択（selectRoute） | 実装済み。有効な経路だけを対象に、要求を満たす経路を priority 順に選ぶ | packages/core/src/acquisition-route.ts |
| 失敗の記録（recordFailure） | 実装済み。blocked が同じ経路で2回以上になったら無効化する | packages/core/src/acquisition-route.ts |
| 接続・交換・再試行（fetchWithRetry） | 実装済み。結果の reason は connect_failed・http_error・retries_exhausted・not_retryable・invalid_request | packages/host/src/fetch-once.ts |
| 取得経路と経路の選択の接続 | 未実装。取得処理は経路を選ばず、selectRoute も recordFailure も呼んでいない | 未実装 |
| ジャーナルへの取得の記録 | 第37節の方針で実装済み（開始と完了・失敗の2件）。経路の情報は含まない | packages/host/src/fetch-journal.ts |

「未確認」とする点は次のとおりです。

- 経路定義（routes）を、どの設定やマニフェストから読むか。コードに経路の定義を読む処理は見当たりません。
- capability の名前の一覧。コードには固定の一覧がなく、`capabilities` は文字列の配列です。http・browser・download・archive は想定の例であり、正式な一覧は決まっていません。
- connectVerifiedTarget の失敗理由に、タイムアウトを表す値があるかどうか。

## 3. 経路の capability と失敗理由

### 3.1 capability

capability は、経路が提供する能力を表す文字列です。core は内容を解釈せず、要求 capability を含むかどうかだけを見ます。

| capability（想定の例） | 想定する経路 | 現状 |
| --- | --- | --- |
| http | HTTP の GET で本文を取る経路（fetchWithRetry を使う） | 想定。実装の経路はこの1つだけ |
| browser | ブラウザで描画してから取る経路 | 未確認（別の Component の範囲） |
| download | ファイルを保存する経路 | 未確認 |
| archive | アーカイブから取り出す経路 | 未確認 |

名前の一覧は、経路を定義する場所と一緒に決めます（未決の点 1 の関連）。この文書では、capability を不透明な文字列として扱います。

### 3.2 失敗理由の対応表

core の失敗理由は timeout・blocked・http_error・other の4種です。host の結果を次のように写します。

| 失敗理由 | 写す元 | 条件 |
| --- | --- | --- |
| timeout | exchangeHttpGet の reason が timeout | 応答の待ちが時間切れ |
| timeout | 接続の時間切れ（connectVerifiedTarget） | 値の形は未確認。確認できるまでは other に写す |
| blocked | fetchWithRetry の http_error で lastStatus が 403 または 451 | 相手が拒否した（未決の点 1 で決定） |
| http_error | fetchWithRetry の http_error（403・451 以外の4xx） | 恒久的な HTTP エラー |
| http_error | retries_exhausted で lastStatus が 429 または 5xx | 再試行しても HTTP エラーが続いた |
| other | connect_failed（タイムアウト以外） | 接続の失敗 |
| other | exchangeHttpGet の socket_error・malformed_response・header_too_large・body_too_large・invalid_request | 通信と応答の不備 |
| other | not_retryable | 再試行しない判定 |
| other | verified-egress の tls_failed・all_candidates_failed | 証明書照合や候補の失敗 |

写す関数は、入力の値を読むだけで、I/O を行いません。結果は4種のどれかに必ず決まります。4種以外の値が入った場合は other に写します。

許可判定の拒否（redirect-policy・destination-allowance の拒否）は、この表に含めません（未決の点 2 で決定）。

## 4. fallback の決め方

### 4.1 選択の仕様（既存の仕様の確認）

selectRoute は次のとおり動きます（packages/core/src/acquisition-route.ts の selectRoute の宣言直前のコメントに従う）。

- enabled が false の経路は候補にしません。
- 要求 capability を全部含む候補があれば、priority の小さい順（同点は配列の順）に並べ、先頭を route、残りを fallbacks とします。
- 全部を満たす候補が無い場合は、不足数が最も少ない候補の不足分を missing として no_route を返します。
- 入力が不正な場合は invalid_input を返し、例外は投げません。

### 4.2 blocked の無効化

recordFailure は、同じ経路の blocked の累計が2回以上になったとき、その経路の enabled を false にします。一度無効化された経路は、同じ state の中では再び有効になりません。blocked 以外の失敗では、経路は無効化されません。

### 4.3 取得段の動き（提案）

1. 取得段は、要求 capability を selectRoute に渡して経路を選ぶ。no_route なら、段は失敗し、missing を記録する。
2. 選んだ経路で fetchWithRetry を1回呼ぶ（経路の定義に従う接続先と許可を使う）。
3. 成功（ok:true）なら終える。失敗（ok:false）なら、3.2 の表で理由を決め、recordFailure で state を更新する。
4. この1回の取得で試していない経路から次を選ぶ。試した経路は、この1回の取得の中だけ候補から外す（呼び出し側が候補の複製で enabled を false にする）。blocked で無効化された経路は、state により外れる。
5. 候補が無くなったら、段は no_route で終える。

1回の取得で試す経路の数は、経路の数を超えません。同じ経路を繰り返し試すことはありません。

## 5. 接続の手順

流れは次のとおりです。

```
取得段
 ├─ selectRoute(routes, required)            … 経路を選ぶ
 ├─ 開始をジャーナルに記録（started）         … 段の開始を1回だけ書く
 ├─ fetchWithRetry(経路の接続先, 許可, 要求)  … 経路で1回取得する（再試行は fetchWithRetry の中）
 │    ├─ 成功 → 終了の記録（completed）へ
 │    └─ 失敗 → 理由を4種へ写す → recordFailure → 次の経路（4.3 の4）
 └─ 候補が無い → 終了の記録（failed、理由は no_route）
```

### 5.1 ジャーナルへの記録（第37節と揃える）

第37節の決定に従い、次のとおり記録します。

- 段の開始で started を1回だけ書きます。
- 段の終わりで completed または failed を1回だけ書きます。
- 経路ごとの失敗は、途中では書きません。ExecutionJournal は failed の後の started を拒否するため、途中の失敗を書くと、後の成功が failed のまま残ります。
- 終了の記録に入れるのは、次の項目です。
  - status（成功時）と attempts（fetchWithRetry の試行数）
  - routeId（最後に試した経路）
  - reason（失敗時。4種のいずれか。no_route は段の結果として別に書く）
  - routeFailures（経路ごとの失敗の要約。routeId と reason の並び）
- 本文とヘッダは入れません（第37節と同じ）。
- ジャーナルへの記録が拒否されても、取得の結果はそのまま返します（第37節と同じ）。

routeFailures を入れるのは、経路の無効化を再開時に組み直すためです（未決の点 3 で決定）。組み直しは、記録された順に recordFailure を再生して行います。

## 6. 未決の点

利用者に確認せず、最善と判断した案を一つ選んで決めます。

### 未決の点 1: blocked に入れる HTTP ステータス

- 候補: (a) 4xx すべて、(b) 401・403・451、(c) 403・451。
- 決定: (c) 403 と 451 だけを blocked にします。
- 理由: 4xx すべてを blocked にすると、存在しないページ（404）でも2回で経路が無効になります。401 は認証が必要な場合を含むため、経路の拒否とは限りません。403 と 451 は相手が明示的に拒否した状態です。fetchWithRetry の結果（http_error と lastStatus）は変えず、写す関数だけで判定します。

### 未決の点 2: 許可判定の拒否を経路の失敗にするか

- 候補: (a) blocked として記録する、(b) 記録せず、取得段を止める、(c) other として記録する。
- 決定: (b) 記録せず、取得段を止めます。
- 理由: 許可の拒否は、経路の性能や相手の状態ではなく、利用者が決めた範囲の外へ出ようとしたことを示します。別の経路でも同じ範囲の外になる可能性が高く、fallback しても意味がありません。この扱いは、既存の許可判定の結果をそのまま返すことで実現できます。

### 未決の点 3: 経路の失敗の記録を、どこに残すか

- 候補: (a) 実行ごとの state だけに持つ、(b) ジャーナルの途中に書く、(c) 終了の記録に要約として入れる。
- 決定: (c) 終了の記録の routeFailures に要約として入れ、再開時は記録された順に recordFailure を再生して state を組み直します。
- 理由: (b) は第37節の決定と衝突します。(a) だけだと、再開時に blocked の無効化が消えて、同じ経路を再び試します。(c) なら、記録の形を増やすだけで、途中の失敗を書かずに済みます。routeFailures は routeId と reason だけなので、本文を含みません。

## 7. 受け入れの試験案

段の試験は、実時間・実通信を使わずに行います。fetchWithRetry の connect と、sleep・now を注入します。

| 試験 | 内容 | 期待 |
| --- | --- | --- |
| 写しの全件 | 3.2 の表の各入力を写す | 4種のどれかになる。未知の入力は other |
| 403・451 | lastStatus 403 と 451 の http_error | blocked |
| 404 と 429 の枯渇 | 404 の http_error、429 の retries_exhausted | http_error |
| 選択の順序 | priority が異なる3経路 | 先頭が route、残りが priority 順の fallbacks |
| 無効な経路 | enabled が false の経路を含む | 候補にならない |
| no_route | どの経路も capability を満たさない | no_route と不足の capability |
| fallback | 1つ目が timeout、2つ目が成功 | 2つ目の結果を返し、routeFailures に1件残る |
| 同じ経路を試さない | 全経路が失敗 | 試す回数は経路数以下 |
| blocked の無効化 | 同じ経路が blocked を2回 | 次の取得の選択で候補から外れる |
| 許可の拒否 | 許可判定が拒否 | 経路の失敗は記録されず、段が止まる |
| ジャーナルの形 | 途中の失敗があった取得 | 記録は開始と終了の2件。本文とヘッダを含まない |
| 再開 | routeFailures から state を組み直す | 元の state と同じ enabled になる |
| 不正な入力 | routes が配列でない、reason が不正 | invalid_input、または TypeError（既存の関数の仕様どおり） |

## 8. 段階的な実装計画

| 段階 | 内容 | 場所 | 完了の条件 |
| --- | --- | --- | --- |
| 1 | 3.2 の写す関数（純粋関数）と試験 | packages/core（失敗理由の写し） | 試験「写しの全件」「403・451」「404 と 429」が通る |
| 2 | 取得段（経路の選択・fetchWithRetry・recordFailure・fallback） | packages/host | 試験「選択の順序」から「不正な入力」まで通る |
| 3 | 終了の記録（routeFailures を含む）と、再開時の state の組み直し | packages/host（fetch-journal の周辺） | 試験「ジャーナルの形」「再開」が通る |
| 4 | 経路の定義を読む処理 | 未確認（経路の定義の場所を決めてから） | 経路の定義を読んで、段2の入力に渡せる |
| 5 | 他の capability（browser・download・archive）の経路 | 未確認（別の Component の範囲） | 本文の対象外。別の設計書で扱う |

段1と段2は、既存の API を変えずに追加できます。段3は、ジャーナルの記録の形を広げるため、第37節の記述を同じ作業で更新します。段4と段5は、この文書の範囲外です。

## 9. 対象外

- 経路の具体的な定義（どの経路がどの capability を持つか）。
- browser・download・archive の実装。
- 本文の保存先と後続の段への渡し方（第33節 33.4 の未決の点）。
- 予算（件数・時間・バイト）の単位。
