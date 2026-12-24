import assert from "node:assert/strict";
import test from "node:test";

import { resolveDownloadFilename } from "../download-filename-resolver.mjs";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: 非オブジェクトの入力（数値・文字列・真偽値・配列）で例外を投げず、空でない文字列を返すこと
test("非オブジェクトの入力は例外なく既定の名前を返す", () => {
  for (const input of [42, "text", true, ["a.txt"], Symbol("s")]) {
    const name = resolveDownloadFilename(input);
    assert.equal(typeof name, "string", String(typeof input));
    assert.notEqual(name, "", String(typeof input));
  }
});

// 目的: null と undefined の入力で例外を投げず、既定の名前 download を返すこと
test("null と undefined の入力は download を返す", () => {
  assert.equal(resolveDownloadFilename(null), "download");
  assert.equal(resolveDownloadFilename(undefined), "download");
});

// 目的: 各値に文字列以外（数値・配列・オブジェクト・null）を入れても例外なく、空でない文字列を返すこと
test("各値に非文字列を入れても無視して文字列を返す", () => {
  const name = resolveDownloadFilename({
    contentDisposition: 123,
    url: { href: "https://example.com/a.txt" },
    contentType: ["image/png"],
    fallback: null,
  });
  assert.equal(name, "download");
});

// 目的: 10万文字の保存名が 200 コードポイント以内に切られ、拡張子が残ること
test("10万文字の filename は 200 文字以内に切られ拡張子を残す", () => {
  const name = resolveDownloadFilename({
    contentDisposition: `attachment; filename="${"a".repeat(100_000)}.txt"`,
  });
  assert.equal(typeof name, "string");
  assert.ok([...name].length <= 200, `length ${[...name].length}`);
  assert.ok(name.endsWith(".txt"));
});

// 目的: 10万文字の Content-Disposition（filename なし）と URL で例外なく文字列を返すこと
test("10万文字のヘッダと URL でも例外なく文字列を返す", () => {
  const name = resolveDownloadFilename({
    contentDisposition: `attachment; x=${"b".repeat(100_000)}`,
    url: `https://example.com/${"c".repeat(100_000)}`,
  });
  assert.equal(typeof name, "string");
  assert.notEqual(name, "");
});

// 目的: 循環参照を持つオブジェクトを値に入れても例外なく、無効な候補として飛ばされること
test("循環参照の値は無効な候補として飛ばされる", () => {
  const circular = makeCircular();
  assert.equal(resolveDownloadFilename(circular), "download");
  assert.equal(
    resolveDownloadFilename({ contentDisposition: circular, url: circular, fallback: "safe.txt" }),
    "safe.txt",
  );
});

// 目的: JSON 由来の __proto__ という鍵を、設定として読まず、Object.prototype も汚染しないこと
test("__proto__ の鍵は設定として読まれず汚染も起きない", () => {
  const input = JSON.parse('{"__proto__":{"contentDisposition":"attachment; filename=\\"evil.exe\\""},"url":"https://example.com/a/b.pdf"}');
  assert.equal(resolveDownloadFilename(input), "b.pdf");
  assert.equal({}.contentDisposition, undefined);
  assert.equal({}.filename, undefined);
});

// 目的: 空の入力（空オブジェクト・空文字の候補）は download になり、contentType があれば拡張子を補うこと
test("空の入力は download になり contentType から拡張子を補う", () => {
  assert.equal(resolveDownloadFilename({}), "download");
  assert.equal(
    resolveDownloadFilename({ contentDisposition: "", url: "", fallback: "" }),
    "download",
  );
  assert.equal(resolveDownloadFilename({ contentType: "image/png" }), "download.png");
});
