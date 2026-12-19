import assert from "node:assert/strict";
import test from "node:test";

import { chooseMode, expandKeywords, interpretQuery } from "../query-interpreter.mjs";

test("空白・読点・カンマで語を分ける", () => {
  const r = interpretQuery("Rust、async,tokio　ライブラリ");
  assert.deepEqual(r.keywords, ["Rust", "async", "tokio", "ライブラリ"]);
});

test("「除く」の単独語は直前の語を除外に回す", () => {
  const r = interpretQuery("Rust python 除く");
  assert.deepEqual(r.keywords, ["Rust"]);
  assert.deepEqual(r.exclude, ["python"]);
  assert.equal(r.confidence, "high");
});

test("「以外」「except」も除外として扱う", () => {
  assert.deepEqual(interpretQuery("猫 犬 以外").exclude, ["犬"]);
  assert.deepEqual(interpretQuery("cats dogs except").exclude, ["dogs"]);
});

test("「広告除く」のように接尾した語は前半を除外する", () => {
  const r = interpretQuery("ニュース記事 広告除く");
  assert.deepEqual(r.exclude, ["広告"]);
  assert.deepEqual(r.keywords, ["記事"]);
});

test("「-語」は除外語になる", () => {
  const r = interpretQuery("rust -python");
  assert.deepEqual(r.keywords, ["rust"]);
  assert.deepEqual(r.exclude, ["python"]);
});

test("記号だけの「-」は除外語にしない", () => {
  const r = interpretQuery("rust -");
  assert.deepEqual(r.keywords, ["rust", "-"]);
  assert.deepEqual(r.exclude, []);
});

test("件数指定は maxCount（数値）になる", () => {
  assert.equal(interpretQuery("りんご 10件").maxCount, 10);
  assert.equal(interpretQuery("りんご 上位5件").maxCount, 5);
  assert.deepEqual(interpretQuery("りんご 10件").keywords, ["りんご"]);
});

test("件数が無ければ maxCount は null", () => {
  assert.equal(interpretQuery("rust async").maxCount, null);
});

test("情報源の語は sourceHint になり、検索語からは除かれる", () => {
  const r = interpretQuery("Rust 公式");
  assert.equal(r.sourceHint, "official");
  assert.deepEqual(r.keywords, ["Rust"]);
  assert.equal(interpretQuery("AI ニュース").sourceHint, "news");
  assert.equal(interpretQuery("rust official").sourceHint, "official");
});

test("部分一致の情報源語は残りを検索語に残す", () => {
  const r = interpretQuery("Rust公式");
  assert.equal(r.sourceHint, "official");
  assert.deepEqual(r.keywords, ["Rust"]);
});

test("英語の news は newsletter に一致しない", () => {
  const r = interpretQuery("newsletter");
  assert.equal(r.sourceHint, null);
  assert.deepEqual(r.keywords, ["newsletter"]);
});

test("指示語が無い依頼文は keywords に残り confidence は low", () => {
  const r = interpretQuery("rust async tokio");
  assert.deepEqual(r.keywords, ["rust", "async", "tokio"]);
  assert.equal(r.confidence, "low");
  assert.equal(r.maxCount, null);
  assert.equal(r.sourceHint, null);
});

test("指示語があっても検索語が空なら confidence は low", () => {
  const r = interpretQuery("10件 公式");
  assert.deepEqual(r.keywords, []);
  assert.equal(r.confidence, "low");
});

test("空文字・非文字列は空の条件で low を返す", () => {
  for (const input of ["", "   ", null, undefined, 42]) {
    const r = interpretQuery(input);
    assert.deepEqual(r.keywords, []);
    assert.deepEqual(r.exclude, []);
    assert.equal(r.confidence, "low");
  }
});

test("除外語と同じ検索語は keywords に残さず、重複も除く", () => {
  const r = interpretQuery("rust rust python python 除く");
  assert.deepEqual(r.keywords, ["rust"]);
  assert.deepEqual(r.exclude, ["python"]);
});

test("expandKeywords は同義語を追加し、重複を除く", () => {
  const out = expandKeywords(["car", "auto"], { car: ["automobile", "auto"], auto: ["car"] });
  assert.deepEqual(out, ["car", "automobile", "auto"]);
});

test("expandKeywords は辞書が無ければ検索語をそのまま返す", () => {
  assert.deepEqual(expandKeywords(["a", "a", ""], undefined), ["a"]);
  assert.deepEqual(expandKeywords(["a"], null), ["a"]);
});

test("expandKeywords は Object.prototype の値を同義語として拾わない", () => {
  assert.deepEqual(expandKeywords(["constructor", "toString"], {}), ["constructor", "toString"]);
});

test("expandKeywords は配列でない入力に空配列を返す", () => {
  assert.deepEqual(expandKeywords("rust", {}), []);
});

test("expandKeywords は同義語の同義語まで展開しない", () => {
  const out = expandKeywords(["a"], { a: ["b"], b: ["c"] });
  assert.deepEqual(out, ["a", "b"]);
});

test("chooseMode は利用者の指定を最優先する", () => {
  assert.equal(chooseMode({ confidence: "low", userOverride: "auto" }), "auto");
  assert.equal(chooseMode({ confidence: "high", userOverride: "manual" }), "manual");
});

test("chooseMode は無効な指定を無視して信頼度で決める", () => {
  assert.equal(chooseMode({ confidence: "low", userOverride: "fast" }), "manual");
  assert.equal(chooseMode({ confidence: "high", userOverride: "fast" }), "auto");
});

test("chooseMode は低信頼なら manual、それ以外は auto", () => {
  assert.equal(chooseMode({ confidence: "low" }), "manual");
  assert.equal(chooseMode({ confidence: "high" }), "auto");
  assert.equal(chooseMode(), "auto");
});

test("interpretQuery の結果を chooseMode に渡せる", () => {
  const low = interpretQuery("rust async");
  assert.equal(chooseMode({ confidence: low.confidence }), "manual");
  const high = interpretQuery("rust python 除く 10件");
  assert.equal(chooseMode({ confidence: high.confidence }), "auto");
});
