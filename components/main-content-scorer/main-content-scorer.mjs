/*
{
  "責務": {
    "BOILERPLATE_TAGS": "本文ではないと見なすタグ名の集合（nav/footer/aside/header）",
    "scoreBlocks": "簡略化したブロック列を本文とノイズに分類する",
    "joinKept": "採用されたブロックの本文を入力順に連結する"
  },
  "処理": {
    "BOILERPLATE_TAGS": "小文字のタグ名を集合として保持する",
    "scoreBlocks": "各ブロックを空・定型タグ・短文・リンク過多の順に判定し、残りを本文とする",
    "joinKept": "kept の index を順に取り出し、対応する text を改行で連結する"
  },
  "引数": {
    "BOILERPLATE_TAGS": "なし（定数）",
    "scoreBlocks": "blocks: {text, linkTextLength, tagName} の配列。options: {minTextLength=25, maxLinkDensity=0.33}",
    "joinKept": "blocks: scoreBlocks に渡した配列。kept: 採用された index の配列"
  },
  "戻り値": {
    "BOILERPLATE_TAGS": "Set<string>",
    "scoreBlocks": "{kept: 採用された index の配列, dropped: [{index, reason}]}",
    "joinKept": "連結した本文の文字列"
  },
  "エラー": {
    "scoreBlocks": "blocks が配列でない場合は TypeError を投げる",
    "joinKept": "kept が配列でない場合は TypeError を投げる"
  },
  "補足": [
    "HTML解析は行わない。入力は呼び出し側が簡略化したブロック列を前提とする",
    "reason は empty, boilerplate_tag, too_short, link_dense, invalid_block のいずれか",
    "純粋関数であり、通信・ファイル書込・外部状態の変更は行わない"
  ]
}
*/
const BOILERPLATE_TAGS = new Set(["nav", "footer", "aside", "header"]);

/*
{
  "責務": { "scoreBlocks": "簡略化したブロック列を本文（kept）とノイズ（dropped）に分類する" },
  "処理": [
    "blocks が配列であることを検証する",
    "各ブロックについて empty, boilerplate_tag, too_short, link_dense の順に除外判定する",
    "どれにも該当しないブロックの index を kept に入れる"
  ],
  "引数": {
    "blocks": "{text: 本文文字列, linkTextLength: リンク内テキストの長さ, tagName: タグ名} の配列",
    "options": "省略可。minTextLength（既定 25）と maxLinkDensity（既定 0.33）を持つオブジェクト"
  },
  "戻り値": {
    "kept": "本文と判定したブロックの index の配列（入力順）",
    "dropped": "除外したブロックの {index, reason} の配列（入力順）"
  },
  "エラー": {
    "TypeError": "blocks が配列でない場合"
  },
  "補足": [
    "linkDensity は linkTextLength を trim 後の text 長で割った値とする",
    "linkTextLength が Infinity など有限でない数値の場合は linkDensity を無限大とみなし、link_dense とする（1e9 などの有限値は従来どおり割って判定する）",
    "text が空白のみの場合は reason: empty とする",
    "ブロック自体がオブジェクトでない場合は reason: invalid_block とする"
  ]
}
*/
export function scoreBlocks(blocks, { minTextLength = 25, maxLinkDensity = 0.33 } = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError("blocks は配列である必要があります");
  }
  const kept = [];
  const dropped = [];
  blocks.forEach((block, index) => {
    // 対象外の値（null や文字列など）は判定せず除外する
    if (block === null || typeof block !== "object") {
      dropped.push({ index, reason: "invalid_block" });
      return;
    }
    // 前後の空白を除いた本文長を基準にする
    const text = typeof block.text === "string" ? block.text.trim() : "";
    const textLength = text.length;
    if (textLength === 0) {
      dropped.push({ index, reason: "empty" });
      return;
    }
    // タグ名は大文字小文字を区別しない
    const tag = typeof block.tagName === "string" ? block.tagName.toLowerCase() : "";
    if (BOILERPLATE_TAGS.has(tag)) {
      dropped.push({ index, reason: "boilerplate_tag" });
      return;
    }
    if (textLength < minTextLength) {
      dropped.push({ index, reason: "too_short" });
      return;
    }
    // リンク内テキストの割合がしきい値を超えるものはナビゲーション等とみなす
    // 数値だが有限でない（Infinity・NaN）リンク長は、リンク過多として扱う
    const rawLink = block.linkTextLength;
    const nonFiniteLink = typeof rawLink === "number" && !Number.isFinite(rawLink);
    const linkTextLength = Number.isFinite(rawLink) ? rawLink : 0;
    const linkDensity = nonFiniteLink ? Infinity : linkTextLength / textLength;
    if (linkDensity > maxLinkDensity) {
      dropped.push({ index, reason: "link_dense" });
      return;
    }
    kept.push(index);
  });
  return { kept, dropped };
}

/*
{
  "責務": { "joinKept": "採用されたブロックの本文を入力順に改行で連結する" },
  "処理": [
    "kept が配列であることを検証する",
    "kept の各 index に対応する blocks の text を取り出す",
    "存在する text を改行で連結して返す"
  ],
  "引数": {
    "blocks": "scoreBlocks に渡したブロック列",
    "kept": "scoreBlocks が返した採用 index の配列"
  },
  "戻り値": { "text": "連結した本文の文字列。採用が無い場合は空文字" },
  "エラー": {
    "TypeError": "kept が配列でない場合、または blocks が配列でない場合"
  },
  "補足": [
    "範囲外の index や text を持たないブロックは読み飛ばす"
  ]
}
*/
export function joinKept(blocks, kept) {
  if (!Array.isArray(blocks) || !Array.isArray(kept)) {
    throw new TypeError("blocks と kept は配列である必要があります");
  }
  const parts = [];
  for (const index of kept) {
    const block = blocks[index];
    // 範囲外や本文を持たないブロックは連結しない
    if (block && typeof block.text === "string") {
      parts.push(block.text.trim());
    }
  }
  return parts.join("\n");
}
