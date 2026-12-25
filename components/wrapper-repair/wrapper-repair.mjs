/*
{
  "責務": "保存時のfingerprintを新しいDOM木と照合し、最も一致度の高いノードを候補として返す。自動修復は行わず、selector破損の有無を判定する",
  "処理": [
    "木を前順（深さ優先・親が先）に走査し、各ノードのタグ・classes・text・祖先込みのパスを得る",
    "fingerprintとの一致度を、tag一致(2)・classes共通割合(最大2)・textHint包含(1)・path末尾一致(1)の合計で算出する",
    "同点は前順で先に現れたノードを採用する",
    "最良スコアが minScore 未満なら not_found を返す"
  ],
  "引数": {
    "tree": "簡略化したノード木 {tag, attrs, text, children}。不正なノードは候補から除外する",
    "fingerprint": "保存時の指紋 {tag, classes:[], textHint, path:[tag...]}",
    "minScore": "候補として採用する最小スコア。既定値は3"
  },
  "戻り値": {
    "ok:true": "{ok:true, node, path, score}。pathは根から対象ノードまでのタグ配列",
    "ok:false": "{ok:false, reason:\"not_found\"}"
  },
  "エラー": {
    "TypeError": "fingerprintがオブジェクトでない、またはminScoreが数値でない場合"
  },
  "補足": [
    "入力木は変更しない。通信・ファイル書込は行わない。",
    "classesは attrs.class（空白区切りの文字列）から読む。fingerprintのclassesが空なら classes の得点は0とする。",
    "textHintが空文字なら text の得点は0とする。",
    "pathの末尾一致は、対象ノードのパス（根から自身まで）の末尾が fingerprint.path と一致するかで判定する。"
  ]
}
*/
export const DEFAULT_MIN_SCORE = 3;

// 一致度の配点（合計は最大6点）
const WEIGHTS = { tag: 2, classes: 2, text: 1, path: 1 };

/*
{
  "責務": "attrs.class の空白区切り文字列をクラス名の配列にする",
  "処理": [
    "attrs.class が文字列でなければ空配列を返す",
    "空白で分割し、空要素を除く"
  ],
  "引数": {
    "attrs": "ノードの属性オブジェクト（無い場合もある）"
  },
  "戻り値": {
    "classes": "クラス名の配列"
  },
  "補足": [
    "内部用の関数。副作用は無い。"
  ]
}
*/
function readClasses(attrs) {
  // 属性が無い、またはclassが文字列でない場合は空配列
  if (attrs === null || typeof attrs !== "object") return [];
  if (typeof attrs.class !== "string") return [];
  return attrs.class.split(/\s+/).filter((c) => c.length > 0);
}

/*
{
  "責務": "ノードがfingerprintの各条件に何点で一致するかを算出する",
  "処理": [
    "tagが一致すれば tag の配点を加える",
    "fingerprintのclassesのうち、ノードも持つものの割合に classes の配点を掛けて加える",
    "textHintがノードのtextに含まれれば text の配点を加える",
    "fingerprintのpathがノードのパス末尾と一致すれば path の配点を加える"
  ],
  "引数": {
    "node": "評価対象のノード（tag・attrs・textを持つ）",
    "nodePath": "根から対象ノードまでのタグ配列",
    "fingerprint": "保存時の指紋"
  },
  "戻り値": {
    "score": "0から6の範囲の一致度（classesの割合により小数になりうる）"
  },
  "補足": [
    "内部用の関数。副作用は無い。"
  ]
}
*/
function scoreNode(node, nodePath, fingerprint) {
  let score = 0;

  // タグ一致
  if (node.tag === fingerprint.tag) score += WEIGHTS.tag;

  // classesの共通割合（重複を除いた指紋のクラス数を分母にする）
  const wanted = [...new Set(Array.isArray(fingerprint.classes) ? fingerprint.classes : [])];
  if (wanted.length > 0) {
    const have = new Set(readClasses(node.attrs));
    const common = wanted.filter((c) => have.has(c)).length;
    score += (WEIGHTS.classes * common) / wanted.length;
  }

  // textHintの包含
  const hint = fingerprint.textHint;
  if (typeof hint === "string" && hint.length > 0 && typeof node.text === "string" && node.text.includes(hint)) {
    score += WEIGHTS.text;
  }

  // パス末尾一致（指紋のpathが対象ノードのパスの末尾と並びまで一致するか）
  const fpPath = Array.isArray(fingerprint.path) ? fingerprint.path : [];
  if (fpPath.length > 0 && nodePath.length >= fpPath.length) {
    const tail = nodePath.slice(nodePath.length - fpPath.length);
    if (tail.every((tag, i) => tag === fpPath[i])) score += WEIGHTS.path;
  }

  return score;
}

/*
{
  "責務": "木を前順に走査し、各有効ノードを指定の関数へ渡す",
  "処理": [
    "明示的なスタックで前順に走査する（再帰は使わず、深い木でも RangeError にしない）",
    "ノードがオブジェクトで tag が文字列でなければ、そのノードと子孫を飛ばす",
    "訪問済みの Set で循環や共有されたノードを検出し、2 回目以降は飛ばす",
    "根から自身までのタグ配列を作り、visit に渡す",
    "children が配列なら、その順に子を積み、先頭の子から走査する"
  ],
  "引数": {
    "node": "走査の根となるノード",
    "ancestors": "根から親までのタグ配列（通常は空配列）",
    "visit": "(node, nodePath) を受け取る関数"
  },
  "戻り値": {
    "なし": "visitの結果は呼び出し側で集計する"
  },
  "例外": "例外は投げない（循環は訪問済みの Set で止める）",
  "補足": [
    "内部用の関数。入力木は変更しない。",
    "結果（訪問順と各ノードのタグ配列）は再帰版と同じ"
  ]
}
*/
function walk(node, ancestors, visit) {
  const visited = new Set();
  // 各要素は [ノード, 根から自身までのタグ配列] の組。後に積んだ子を先に取り出すため、子は逆順に積む
  const stack = [[node, ancestors]];
  while (stack.length > 0) {
    const [current, parentPath] = stack.pop();
    // 不正なノードは候補にせず、子孫も辿らない
    if (current === null || typeof current !== "object" || typeof current.tag !== "string") continue;
    // 訪問済みのノードは循環または共有なので、再度は辿らない
    if (visited.has(current)) continue;
    visited.add(current);
    const nodePath = [...parentPath, current.tag];
    visit(current, nodePath);
    const children = Array.isArray(current.children) ? current.children : [];
    for (let i = children.length - 1; i >= 0; i -= 1) {
      stack.push([children[i], nodePath]);
    }
  }
}

/*
{
  "責務": "保存時のfingerprintに最も一致する、新しい木のノードを候補として返す",
  "処理": [
    "fingerprintがオブジェクトであること、minScoreが数値であることを確認する",
    "木を前順に走査し、各ノードのスコアを算出する",
    "スコアが厳密に大きい場合のみ更新するため、同点は前順で先のノードが残る",
    "最良スコアが minScore 以上なら候補を返し、未満なら not_found を返す"
  ],
  "引数": {
    "tree": "簡略化したノード木 {tag, attrs, text, children}",
    "fingerprint": "保存時の指紋 {tag, classes:[], textHint, path:[tag...]}",
    "minScore": "採用する最小スコア。既定値は DEFAULT_MIN_SCORE（3）"
  },
  "戻り値": {
    "ok:true": "{ok:true, node, path, score}。pathは根から対象ノードまでのタグ配列",
    "ok:false": "{ok:false, reason:\"not_found\"}"
  },
  "エラー": {
    "TypeError": "fingerprintがオブジェクトでない、またはminScoreが数値でない場合"
  },
  "補足": [
    "純粋関数。入力を変更せず、通信・ファイル書込は行わない。",
    "返すのは候補の提示であり、selectorの自動修復は行わない。"
  ]
}
*/
export function findBestMatch(tree, fingerprint, minScore = DEFAULT_MIN_SCORE) {
  if (fingerprint === null || typeof fingerprint !== "object") {
    throw new TypeError("fingerprint must be an object");
  }
  if (typeof minScore !== "number" || Number.isNaN(minScore)) {
    throw new TypeError("minScore must be a number");
  }

  // 前順で最初に現れた最良候補（同点は先に現れたものを残す）
  let best = null;
  walk(tree, [], (node, nodePath) => {
    const score = scoreNode(node, nodePath, fingerprint);
    if (best === null || score > best.score) {
      best = { node, path: nodePath, score };
    }
  });

  if (best === null || best.score < minScore) {
    return { ok: false, reason: "not_found" };
  }
  return { ok: true, node: best.node, path: best.path, score: best.score };
}

/*
{
  "責務": "保存時のfingerprintが新しい木で見つかるかを判定し、selectorの破損（ドリフト）を検出する",
  "処理": [
    "findBestMatch で最良候補を探す",
    "候補が見つかれば broken:false を返す",
    "見つからなければ selector_drift の理由付きで broken:true を返す"
  ],
  "引数": {
    "tree": "簡略化したノード木 {tag, attrs, text, children}",
    "fingerprint": "保存時の指紋 {tag, classes:[], textHint, path:[tag...]}",
    "minScore": "一致とみなす最小スコア。既定値は DEFAULT_MIN_SCORE（3）"
  },
  "戻り値": {
    "broken:false": "{broken:false}。一致が minScore 以上",
    "broken:true": "{broken:true, reason:\"selector_drift\"}。一致が minScore 未満"
  },
  "エラー": {
    "TypeError": "findBestMatch と同じ条件"
  },
  "補足": [
    "純粋関数。候補の提示や修復は行わず、破損の有無だけを返す。"
  ]
}
*/
export function detectBreakage(tree, fingerprint, minScore = DEFAULT_MIN_SCORE) {
  const match = findBestMatch(tree, fingerprint, minScore);
  if (match.ok) return { broken: false };
  return { broken: true, reason: "selector_drift" };
}
