# composed-tree-walker

簡易DOM木の中を、通常の子・shadow root・iframe の文書を跨いで走査し、各要素を `{path, tag, text, origin}` で列挙します（Issue #57）。ブラウザは使いません。依存はありません。

```js
import { walkComposed } from "./composed-tree-walker.mjs";
const r = walkComposed(tree, { maxDepth: 64, maxElements: 10000 });
// r = { ok:true, elements:[{ path, tag, text, origin }], truncated }
```

- 入力の木は `{ tag, attrs, text, children, shadow_root?, frame_document? }` です。`shadow_root` と `frame_document` も同じ形の木です。
- `origin` は `light`（通常の木）、`shadow`（shadow root の中）、`frame`（iframe の文書の中）です。
- `shadow_root` と `frame_document` の根も、それぞれ `#shadow`、`#frame` の path で要素として列挙します。
- `text` は自身と子孫（通常の子・shadow・frame）のテキストを文書順に連結し、空白を正規化したものです。
- 深さ上限は根を0として、通常の子・shadow・frame の各移動で1つ増えます。上限を超えたノードは列挙せず `truncated: true` にします。
- 要素数上限に達して未訪問のノードが残った場合も `truncated: true` にします。
- 同じオブジェクトへの再訪（循環を含む）は読み飛ばします。これは打ち切りとみなさず `truncated` は変えません。
- 不正な木は `{ ok:false, reason }` を返します。不正な子・shadow_root・frame_document は読み飛ばします。

## 限界

- `attrs` は列挙結果に含めません。
- 同じオブジェクトが複数の場所に現れると、最初の位置だけで列挙します。
- `text` の集計は子孫をたどるため、大きな木では要素ごとの計算量が増えます。

## operation

- `walk_composed`: 入力 `tree`、`maxDepth?`、`maxElements?`。出力 `elements`、`truncated`。

## テスト

`node --test components/composed-tree-walker/test/*.test.mjs`
