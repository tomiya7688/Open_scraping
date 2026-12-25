import assert from "node:assert/strict";
import test from "node:test";

import { chooseMode, expandKeywords, interpretQuery } from "../query-interpreter.mjs";

// 目的: 文字列以外（null・未定義・数値・配列・オブジェクト）の依頼文は空の条件になり、例外を投げないこと
test("依頼文が文字列でなければ空の条件", () => {
  const expected = { keywords: [], exclude: [], maxCount: null, sourceHint: null, confidence: "low" };
  for (const text of [null, undefined, 42, ["上位3件"], { text: "公式" }]) {
    assert.deepEqual(interpretQuery(text), expected, String(text));
  }
});

// 目的: 空・区切りだけの依頼文は low になり、件数 0 や安全な整数を超える件数は上限にしないこと（境界）
test("空と区切りだけの依頼文と件数の境界", () => {
  assert.equal(interpretQuery("").confidence, "low");
  assert.equal(interpretQuery(" 、,， \t").keywords.length, 0);
  assert.equal(interpretQuery("上位0件").maxCount, null);
  assert.equal(interpretQuery("上位0件").confidence, "low");
  assert.equal(interpretQuery("上位99999999999999999999件").maxCount, null);
  assert.equal(interpretQuery("上位5件").maxCount, 5);
});

// 目的: 「除く」「以外」の単独語は直前の検索語を除外に回し、直前が無ければ何もせず、接尾辞と同じ語は検索語に残さないこと
test("除外の語の扱い", () => {
  assert.deepEqual(interpretQuery("除く"), {
    keywords: [],
    exclude: [],
    maxCount: null,
    sourceHint: null,
    confidence: "low",
  });
  const spaced = interpretQuery("AI 除く");
  assert.deepEqual(spaced.keywords, []);
  assert.deepEqual(spaced.exclude, ["AI"]);
  const suffixed = interpretQuery("AI除く AI");
  assert.deepEqual(suffixed.keywords, []);
  assert.deepEqual(suffixed.exclude, ["AI"]);
  assert.equal(suffixed.confidence, "low");
});

// 目的: 「-語」は除外語にし、記号だけの「-」は除外せず検索語として残し、情報源の語は1語につき最初の一致だけ採用すること
test("除外記号と情報源の語の判定", () => {
  const r = interpretQuery("-広告 AI ニュース");
  assert.deepEqual(r.exclude, ["広告"]);
  assert.deepEqual(r.keywords, ["AI"]);
  assert.equal(r.sourceHint, "news");
  assert.equal(r.confidence, "high");
  assert.deepEqual(interpretQuery("-").keywords, ["-"]);
  assert.equal(interpretQuery("公式ニュース").sourceHint, "official");
  assert.deepEqual(interpretQuery("公式ニュース").keywords, ["ニュース"]);
  // 英語は語単位で一致するため、blogger は blog の一致にならない
  assert.equal(interpretQuery("blogger").sourceHint, null);
});

// 目的: 10万文字相当の依頼文（同じ語の繰り返し・長い数字列）でも完了し、検索語の重複を除くこと（規模）
test("長い依頼文でも完了し重複を除く", () => {
  const r = interpretQuery("AI ".repeat(50_000));
  assert.deepEqual(r.keywords, ["AI"]);
  const digits = interpretQuery("1".repeat(3000) + "件");
  assert.equal(digits.maxCount, null); // 安全な整数に収まらない件数は無視する
});

// 目的: expandKeywords は keywords が配列でなければ空、辞書が無効なら同義語なしで返し、継承プロパティ（constructor 等）を同義語として拾わないこと
test("expandKeywords の無効な入力と継承プロパティ", () => {
  for (const kw of [null, "ab", {}, 42]) {
    assert.deepEqual(expandKeywords(kw, {}), []);
  }
  assert.deepEqual(expandKeywords(["a"], null), ["a"]);
  assert.deepEqual(expandKeywords(["a"], "x"), ["a"]);
  assert.deepEqual(expandKeywords(["a"]), ["a"]);
  const inherited = expandKeywords(["constructor", "toString", "__proto__", "hasOwnProperty"], {});
  assert.deepEqual(inherited, ["constructor", "toString", "__proto__", "hasOwnProperty"]);
});

// 目的: expandKeywords は非文字列・空文字の検索語と同義語を捨て、重複を除き、同義語の値が配列でなければ展開しないこと
test("expandKeywords の非文字列と重複の扱い", () => {
  assert.deepEqual(expandKeywords([1, null, "", "a", "a"], { a: [null, 1, "b", "b", ""] }), ["a", "b"]);
  assert.deepEqual(expandKeywords(["a"], { a: "b" }), ["a"]);
});

// 目的: chooseMode は引数が無い・null でも auto を返し、利用者の指定は信頼度より優先し、不明な指定は無視すること
test("chooseMode の境界", () => {
  assert.equal(chooseMode(), "auto");
  assert.equal(chooseMode(null), "auto");
  assert.equal(chooseMode({}), "auto");
  assert.equal(chooseMode({ confidence: "low" }), "manual");
  assert.equal(chooseMode({ confidence: "low", userOverride: "AUTO" }), "manual");
  assert.equal(chooseMode({ confidence: "high", userOverride: "manual" }), "manual");
  assert.equal(chooseMode({ confidence: "low", userOverride: "auto" }), "auto");
});
