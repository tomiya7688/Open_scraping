// 区切り文字（空白・全角空白・「、」・「,」・「，」）で依頼文を語に分ける
const SEPARATOR = /[\s、,，]+/u;

// 件数指定のパターン（「上位N件」「N件」）
const COUNT_PATTERN = /上位\s*(\d+)\s*件?|(\d+)\s*件/;

// 情報源の種類を表す語と、その正規化後の値（日本語は部分一致、英語は語単位で一致）
const SOURCE_HINTS = [
  [/公式/, "official"],
  [/\bofficial\b/i, "official"],
  [/ニュース/, "news"],
  [/\bnews\b/i, "news"],
  [/ブログ/, "blog"],
  [/\bblog\b/i, "blog"]
];

// 直前の語を除外に回す単独の語
const EXCLUDE_MARKERS = new Set(["除く", "以外", "except", "without"]);

// 語の末尾に付いて、その前の部分を除外語にする接尾辞
const EXCLUDE_SUFFIXES = ["除く", "以外"];

/*
{
  "責務": { "interpretQuery": "規則ベースで依頼文を検索条件に分解する（LLMは使わない）" },
  "処理": [
    "文字列でなければ空の条件を返す",
    "区切り文字で語に分ける",
    "件数指定（上位N件・N件）を maxCount に取り出す",
    "情報源の語（公式・ニュース等）を sourceHint に取り出す",
    "「除く」「以外」「-語」を exclude に回す",
    "残りを keywords に入れ、重複を除く",
    "何らかの指示語が解釈でき、かつ keywords があれば high、それ以外は low にする"
  ],
  "引数": { "text": "利用者の依頼文（日本語・英語の簡単な文）" },
  "戻り値": {
    "keywords": "検索語の配列（重複なし）",
    "exclude": "除外語の配列（重複なし）",
    "maxCount": "件数の上限（数値）。指定が無ければ null",
    "sourceHint": "情報源の種類（official / news / blog）。指定が無ければ null",
    "confidence": "high または low"
  },
  "副作用": {},
  "エラー": {},
  "補足": [
    "純粋関数で、通信・ファイル書込を行わない",
    "形態素解析は行わないため、語の途中に現れる指示語は接尾辞・部分一致だけを扱う",
    "解釈できない依頼文は keywords にそのまま残し confidence を low にする"
  ]
}
*/
export function interpretQuery(text) {
  // 文字列以外は空の条件として扱う
  const tokens = typeof text === "string" ? text.split(SEPARATOR).filter((t) => t !== "") : [];

  const keywords = [];
  const exclude = [];
  let maxCount = null;
  let sourceHint = null;
  // 指示語を1つでも解釈できたかどうか
  let recognized = false;

  for (const raw of tokens) {
    let rest = raw;

    // 件数指定を取り出す（例: 「上位10件」「10件」）
    const countMatch = rest.match(COUNT_PATTERN);
    if (countMatch) {
      const n = Number(countMatch[1] ?? countMatch[2]);
      if (Number.isSafeInteger(n) && n > 0) {
        maxCount = n;
        recognized = true;
      }
      rest = rest.replace(countMatch[0], "");
    }

    // 情報源の語を取り出す（最初に一致したものだけ採用する）
    for (const [pattern, value] of SOURCE_HINTS) {
      if (pattern.test(rest)) {
        sourceHint = value;
        recognized = true;
        rest = rest.replace(pattern, "");
        break;
      }
    }

    // 件数や情報源の語だけでできていた語は、残りがなければ捨てる
    if (rest === "") continue;

    // 「除く」「以外」などの単独語は、直前の検索語を除外に回す
    if (EXCLUDE_MARKERS.has(rest.toLowerCase())) {
      if (keywords.length > 0) {
        exclude.push(keywords.pop());
        recognized = true;
      }
      continue;
    }

    // 「-語」は除外語にする（記号だけの語は除く）
    if (rest.length > 1 && rest.startsWith("-")) {
      exclude.push(rest.slice(1));
      recognized = true;
      continue;
    }

    // 「広告除く」「広告以外」のように接尾辞が付いた語は、前半を除外語にする
    const suffix = EXCLUDE_SUFFIXES.find((s) => rest.endsWith(s) && rest.length > s.length);
    if (suffix) {
      exclude.push(rest.slice(0, -suffix.length));
      recognized = true;
      continue;
    }

    // どの指示語にも当たらない語は検索語として残す
    keywords.push(rest);
  }

  // 除外語と同じ検索語は残さない
  const uniqueExclude = dedupe(exclude);
  const uniqueKeywords = dedupe(keywords).filter((k) => !uniqueExclude.includes(k));
  const confidence = recognized && uniqueKeywords.length > 0 ? "high" : "low";

  return {
    keywords: uniqueKeywords,
    exclude: uniqueExclude,
    maxCount,
    sourceHint,
    confidence
  };
}

/*
{
  "責務": { "expandKeywords": "同義語辞書で検索語を展開し、重複を除いて返す" },
  "処理": [
    "辞書が無ければ空のオブジェクトとして扱う",
    "各検索語を、そのまま、続けてその同義語を順に追加する",
    "空文字と重複は追加しない"
  ],
  "引数": {
    "keywords": "検索語の配列",
    "synonyms": "{語: [同義語]} 形式の同義語辞書"
  },
  "戻り値": { "expanded": "展開後の検索語の配列（入力順・重複なし）" },
  "副作用": {},
  "エラー": {},
  "補足": [
    "辞書の参照には自身のプロパティだけを使い、Object.prototype の値を拾わない",
    "展開は1段のみで、同義語の同義語までは展開しない"
  ]
}
*/
export function expandKeywords(keywords, synonyms) {
  // 辞書が無効な場合は同義語なしとして扱う
  const dict = synonyms !== null && typeof synonyms === "object" ? synonyms : {};
  const out = [];
  const seen = new Set();

  // 空文字と重複を除いて追加する
  const add = (word) => {
    if (typeof word === "string" && word !== "" && !seen.has(word)) {
      seen.add(word);
      out.push(word);
    }
  };

  if (!Array.isArray(keywords)) return out;

  for (const keyword of keywords) {
    add(keyword);
    // 辞書の自身のプロパティだけを同義語として参照する
    if (
      typeof keyword === "string" &&
      Object.prototype.hasOwnProperty.call(dict, keyword) &&
      Array.isArray(dict[keyword])
    ) {
      for (const syn of dict[keyword]) add(syn);
    }
  }
  return out;
}

/*
{
  "責務": { "chooseMode": "検索の実行モードを決める（利用者の指定を優先する）" },
  "処理": [
    "userOverride が auto または manual なら、それをそのまま返す",
    "それ以外で confidence が low なら manual（利用者確認）を返す",
    "それ以外は auto を返す"
  ],
  "引数": {
    "confidence": "interpretQuery が返した信頼度（high / low）",
    "userOverride": "利用者が指定したモード（auto / manual）。省略可"
  },
  "戻り値": { "mode": "auto または manual" },
  "副作用": {},
  "エラー": {},
  "補足": [
    "userOverride に auto・manual 以外の値が来た場合は無視し、信頼度で決める",
    "引数を省略した場合は auto になる"
  ]
}
*/
export function chooseMode(options) {
  const { confidence, userOverride } = options ?? {};
  // 利用者の指定が有効なら最優先する
  if (userOverride === "auto" || userOverride === "manual") return userOverride;
  // 低信頼の解釈は利用者に確認する
  return confidence === "low" ? "manual" : "auto";
}

/*
{
  "責務": { "dedupe": "配列から重複を除き、最初に現れた順序を保つ" },
  "処理": ["Set で重複を判定しながら、初出の値だけを順に集める"],
  "引数": { "list": "文字列の配列" },
  "戻り値": { "unique": "重複を除いた配列" },
  "副作用": {},
  "エラー": {},
  "補足": []
}
*/
function dedupe(list) {
  // 初出の値だけを残す
  return [...new Set(list)];
}
