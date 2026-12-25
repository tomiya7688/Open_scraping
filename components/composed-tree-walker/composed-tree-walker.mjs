// 既定の深さ上限（根を深さ0とし、通常の子・shadow root・frame の各移動で +1）
const DEFAULT_MAX_DEPTH = 64;
// 既定の要素数上限（列挙する要素の総数）
const DEFAULT_MAX_ELEMENTS = 10000;

/*
{
  "責務": { "isNodeLike": "値が木のノードとして扱えるか（非 null のオブジェクトで tag が文字列か）を判定する" },
  "処理": [ "null、配列、非オブジェクトを除外する", "tag が文字列であることを確かめる" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "ノードとして扱えるなら true" }
}
*/
function isNodeLike(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && typeof value.tag === "string";
}

/*
{
  "責務": { "listChildren": "ノードの直下の移動先（通常の子、shadow root、frame の文書）を文書順に返す" },
  "処理": [
    "children 配列のうちノードとして扱えるものを、添字付きの区分名で集める",
    "shadow_root があれば shadow 区分として末尾に加える",
    "frame_document があれば frame 区分としてさらに末尾に加える"
  ],
  "引数": { "node": "{tag, children, shadow_root?, frame_document?} 形式のノード" },
  "戻り値": { "result": "{ node, segment, origin } の配列。origin が null の要素は親の origin を引き継ぐ" },
  "補足": [ "segment は path の 1 区分で、通常の子は tag[添字]、shadow は #shadow、frame は #frame" ]
}
*/
function listChildren(node) {
  const out = [];
  const kids = Array.isArray(node.children) ? node.children : [];
  kids.forEach((kid, i) => {
    if (isNodeLike(kid)) out.push({ node: kid, segment: String(kid.tag) + "[" + i + "]", origin: null });
  });
  if (isNodeLike(node.shadow_root)) out.push({ node: node.shadow_root, segment: "#shadow", origin: "shadow" });
  if (isNodeLike(node.frame_document)) out.push({ node: node.frame_document, segment: "#frame", origin: "frame" });
  return out;
}

/*
{
  "責務": { "normalizeSpaces": "連続する空白を 1 つの半角スペースにし、前後の空白を取り除く" },
  "処理": [ "\\s の連続を半角スペースに置換する", "前後を trim する" ],
  "引数": { "text": "正規化する文字列" },
  "戻り値": { "result": "空白を正規化した文字列" }
}
*/
function normalizeSpaces(text) {
  return text.replace(/\s+/g, " ").trim();
}

/*
{
  "責務": { "collectText": "部品の子孫（通常の子・shadow・frame を含む）のテキストを文書順に連結する" },
  "処理": [
    "根から明示スタックで文書順にたどる",
    "同じオブジェクトは 1 回だけ数える（循環を読み飛ばす）",
    "深さ上限を超えるノードは含めない",
    "連結後に空白を正規化する"
  ],
  "引数": {
    "root": "テキストを集める起点のノード",
    "maxDepth": "深さ上限",
    "rootDepth": "起点ノードの深さ"
  },
  "戻り値": { "result": "正規化済みのテキスト文字列" },
  "補足": [ "text が文字列でないノードは寄与しない" ]
}
*/
function collectText(root, maxDepth, rootDepth) {
  const parts = [];
  // このテキスト集計内で既に読んだノード（循環と再訪の防止）
  const seen = new Set();
  const stack = [{ node: root, depth: rootDepth }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop();
    if (seen.has(node) || depth > maxDepth) continue;
    seen.add(node);
    if (typeof node.text === "string") parts.push(node.text);
    // 文書順に読むため、逆順に積む
    const kids = listChildren(node);
    for (let i = kids.length - 1; i >= 0; i--) {
      stack.push({ node: kids[i].node, depth: depth + 1 });
    }
  }
  return normalizeSpaces(parts.join(" "));
}

/*
{
  "責務": { "walkComposed": "通常の子・shadow root・iframe の文書を跨いで木を走査し、各要素を列挙する純粋関数" },
  "処理": [
    "tree がノードとして扱えなければ ok:false を返す",
    "明示スタックで深さ優先・文書順に訪れる",
    "既に訪れたオブジェクトは読み飛ばし、循環を打ち切る",
    "深さ上限を超えたノードは列挙せず truncated にする",
    "要素数上限に達して未訪問のノードが残れば truncated にして止める",
    "各要素を { path, tag, text, origin } にして列挙する"
  ],
  "引数": {
    "tree": "{tag, attrs, text, children, shadow_root?, frame_document?} の根ノード",
    "options": "{ maxDepth?: 深さ上限(既定64), maxElements?: 要素数上限(既定10000) }"
  },
  "戻り値": "成功: { ok:true, elements:[{path, tag, text, origin}], truncated }。tree が不正なら { ok:false, reason }",
  "エラー": { "INVALID_TREE": "tree が {tag} を持つオブジェクトでない（reason に理由を入れる）" },
  "補足": [
    "origin は light（通常の木）、shadow（shadow_root の中）、frame（frame_document の中）",
    "shadow_root と frame_document の根もそれぞれ要素として列挙する",
    "循環や再訪は打ち切りであり truncated にはしない",
    "入力は変更しない",
    "options が null の場合は未指定と同じく既定値を使う"
  ]
}
*/
export function walkComposed(tree, options) {
  // options が null・未指定の場合は空オブジェクトとして扱う
  const opts = options ?? {};
  if (!isNodeLike(tree)) {
    return { ok: false, reason: "tree は {tag, children} 形式のオブジェクトである必要があります" };
  }
  const maxDepth = Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : DEFAULT_MAX_DEPTH;
  const maxElements = Number.isInteger(opts.maxElements) && opts.maxElements > 0
    ? opts.maxElements
    : DEFAULT_MAX_ELEMENTS;
  const elements = [];
  let truncated = false;
  // 訪れた（列挙した）ノードの集合。同じオブジェクトへの再訪を防ぐ
  const visited = new Set();
  // 明示スタックで再帰を避ける（深い木でもスタック溢れしない）
  const stack = [{ node: tree, path: "/" + tree.tag + "[0]", depth: 0, origin: "light" }];
  while (stack.length > 0) {
    const item = stack.pop();
    if (visited.has(item.node)) continue;
    if (item.depth > maxDepth) {
      truncated = true;
      continue;
    }
    if (elements.length >= maxElements) {
      truncated = true;
      break;
    }
    visited.add(item.node);
    elements.push({
      path: item.path,
      tag: String(item.node.tag),
      text: collectText(item.node, maxDepth, item.depth),
      origin: item.origin
    });
    const kids = listChildren(item.node);
    // 文書順に処理するため、逆順にスタックへ積む
    for (let i = kids.length - 1; i >= 0; i--) {
      const kid = kids[i];
      stack.push({
        node: kid.node,
        path: item.path + "/" + kid.segment,
        depth: item.depth + 1,
        origin: kid.origin ?? item.origin
      });
    }
  }
  return { ok: true, elements, truncated };
}
