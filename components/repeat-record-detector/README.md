# repeat-record-detector

簡易DOM木（`{tag, attrs, children, text}`）から、同じ署名の兄弟が2回以上並ぶ領域を検出します（Issue #48）。依存はありません。

```js
import { detectRepeats } from "./repeat-record-detector.mjs";
const r = detectRepeats(tree, { maxDepth: 64, maxNodes: 10000 });
// r = { ok:true, regions:[{ path, tag, count, signature, records }], truncated, visited }
```

- 署名は `tag(子タグ,...)` です。path は `/tag[位置]` の連結です。
- 深さ・ノード数の上限で打ち切ると `truncated: true` になります。

## 限界

- 署名は子のタグ名のみで、属性・テキスト・孫以下は見ません。
- 兄弟が隣り合うかは問わず、同じ署名を数えます。

## テスト

`node --test components/repeat-record-detector/test/*.test.mjs`
