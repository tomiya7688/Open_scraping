# 自然言語解釈部品：条件分解・検索語展開・手動／自動優先（開発版 v0.1）

日本語・英語の簡単な依頼文を、検索条件 `{ keywords, exclude, maxCount, sourceHint }` に規則ベースで分解する部品です。Issue #31 のうち、LLMを使わない条件分解部分を扱います。

## 重要な限界（LLMを使わない規則ベースの制約）

- **文法を理解しません。** 単語の区切りと、「除く」「以外」「-語」「〜件」「上位N」「公式」「ニュース」などの決まった語だけを見ます。
- **形態素解析をしません。** 語の途中に現れる指示語は、接尾辞（「広告除く」）や部分一致（「Rust公式」）としてだけ扱います。「広告を除いて」のような助詞を含む言い回しは解釈できません。
- **否定や条件の入れ子を扱えません。** 「AまたはB」「Aでなく、かつBの場合のみ」などは解釈できず、`confidence: "low"` になります。
- **同義語は辞書で与えます。** 辞書に無い言い換えは展開されません。
- 解釈できない依頼文は、語をそのまま `keywords` に入れ、`confidence: "low"` を返します。その場合は `chooseMode` により利用者確認（`manual`）に回すことを前提とします。

## 仕様

### `interpretQuery(text)`

- 区切りは空白・全角空白・「、」・「,」・「，」です。
- `除く`・`以外`・`except`・`without` の単独語は、直前の検索語を `exclude` に移します。`広告除く` や `広告以外` のように接尾すると、前半を `exclude` に入れます。`-語` も `exclude` になります。
- `N件`・`上位N件` は `maxCount`（数値）になります。指定が無ければ `null` です。
- `公式`（`official`）・`ニュース`（`news`）・`ブログ`（`blog`）は `sourceHint` になります。指定が無ければ `null` です。
- 指示語が1つ以上解釈でき、かつ `keywords` が空でなければ `confidence: "high"`、それ以外は `"low"` です。
- 純粋関数で、通信・ファイル書込・外部ライブラリを使いません。

### `expandKeywords(keywords, synonyms)`

- `synonyms` は `{ 語: [同義語] }` の辞書です。各検索語の後に同義語を追加します。
- 空文字と重複は除きます。展開は1段だけです。

### `chooseMode({ confidence, userOverride })`

- `userOverride` が `"auto"` か `"manual"` ならその値を返します。それ以外の値は無視します。
- それ以外で `confidence` が `"low"` なら `"manual"`、それ以外は `"auto"` を返します。

## 出力例

```json
{ "keywords": ["Rust", "async"], "exclude": ["python"], "maxCount": 10, "sourceHint": "official", "confidence": "high" }
```

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/query-interpreter/test/*.test.mjs`
