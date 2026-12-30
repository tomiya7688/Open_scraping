// 既定の探索深さ上限（根を深さ0とする）
const DEFAULT_MAX_DEPTH = 64;
// 既定の探索ノード数上限
const DEFAULT_MAX_NODES = 10000;
// 繰り返しとみなす最小回数
const MIN_REPEAT = 2;

/*
{
  "責務": "ノードの署名（自身のタグ名と、子のタグ名の並び）を作る",
  "処理": ["子のうちオブジェクトのものだけタグ名を集める", "tag(子1,子2,...) の形に連結する"],
  "引数": { "node": "{tag, attrs, children, text} 形式のノード" },
  "戻り値": "署名の文字列"
}
*/
function signatureOf(node) {
  const kids = Array.isArray(node.children) ? node.children : [];
  const tags = kids.filter((k) => k !== null && typeof k === "object").map((k) => String(k.tag));
  return String(node.tag) + "(" + tags.join(",") + ")";
}

/*
{
  "責務": "簡易DOM木から、同じ署名の兄弟が2回以上並ぶ領域を検出する純粋関数",
  "処理": [
    "幅優先ではなく深さ優先で木をたどり、深さ・ノード数の上限で打ち切る",
    "各親ノードの子を署名でまとめ、2件以上のものを領域として記録する",
    "親のパスは tag[兄弟内の位置] を / で連結した文字列にする"
  ],
  "引数": {
    "tree": "{tag, attrs, children, text} の根ノード",
    "options": "{ maxDepth?: 深さ上限(既定64), maxNodes?: ノード数上限(既定10000) }。null は未指定（{}）と同じ扱い"
  },
  "戻り値": "成功: { ok:true, regions:[{ path, tag, count, signature, records:[{index, signature}] }], truncated, visited }。tree が不正なら { ok:false, reason }",
  "補足": "records の index は親の children 内の位置。入力は変更しない"
}
*/
export function detectRepeats(tree, options = {}) {
  if (tree === null || typeof tree !== "object" || Array.isArray(tree) || typeof tree.tag !== "string") {
    return { ok: false, reason: "tree は {tag, children} 形式のオブジェクトである必要があります" };
  }
  // null の options は未指定と同じ既定値として扱う
  const opts = options ?? {};
  const maxDepth = Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : DEFAULT_MAX_DEPTH;
  const maxNodes = Number.isInteger(opts.maxNodes) && opts.maxNodes > 0 ? opts.maxNodes : DEFAULT_MAX_NODES;
  const regions = [];
  let visited = 0;
  let truncated = false;
  // 明示スタックで再帰を避ける（深い木でもスタック溢れしない）
  const stack = [{ node: tree, path: "/" + tree.tag + "[0]", depth: 0 }];
  while (stack.length > 0) {
    const { node, path, depth } = stack.pop();
    if (visited >= maxNodes) { truncated = true; break; }
    visited += 1;
    const kids = Array.isArray(node.children) ? node.children : [];
    const groups = new Map();
    const elems = [];
    kids.forEach((k, index) => {
      if (k === null || typeof k !== "object") return;
      const sig = signatureOf(k);
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(index);
      elems.push({ k, index });
    });
    for (const [sig, indexes] of groups) {
      if (indexes.length >= MIN_REPEAT) {
        regions.push({
          path,
          tag: String(kids[indexes[0]].tag),
          count: indexes.length,
          signature: sig,
          records: indexes.map((index) => ({ index, signature: sig }))
        });
      }
    }
    if (elems.length > 0 && depth >= maxDepth) { truncated = true; continue; }
    // 逆順に積み、文書順で処理する
    for (let i = elems.length - 1; i >= 0; i--) {
      stack.push({ node: elems[i].k, path: path + "/" + elems[i].k.tag + "[" + elems[i].index + "]", depth: depth + 1 });
    }
  }
  return { ok: true, regions, truncated, visited };
}
