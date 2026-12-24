import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDownloadFilename } from "../download-filename-resolver.mjs";

test("filename* の UTF-8 パーセント符号化を復号する", () => {
  const name = resolveDownloadFilename({
    contentDisposition: "attachment; filename*=UTF-8''%E6%97%A5%E6%9C%AC%E8%AA%9E.txt",
  });
  assert.equal(name, "日本語.txt");
});

test("filename* が filename より優先される", () => {
  const name = resolveDownloadFilename({
    contentDisposition: "attachment; filename=\"a.txt\"; filename*=UTF-8''b.txt",
  });
  assert.equal(name, "b.txt");
});

test("引用符の中の区切り文字を含む filename を読める", () => {
  const name = resolveDownloadFilename({
    contentDisposition: 'attachment; filename="x;y.txt"',
  });
  assert.equal(name, "x;y.txt");
});

test("URL のパス末尾を使い、パーセント復号する", () => {
  const name = resolveDownloadFilename({
    url: "https://example.com/files/data%20set.csv?x=1",
    fallback: "other.bin",
  });
  assert.equal(name, "data set.csv");
});

test("URL にファイル名が無ければ fallback、それも無ければ download を使う", () => {
  assert.equal(resolveDownloadFilename({ url: "https://example.com/", fallback: "saved.bin" }), "saved.bin");
  assert.equal(resolveDownloadFilename({}), "download");
});

test("パス区切りと制御文字を安全な形にする", () => {
  const slash = resolveDownloadFilename({ contentDisposition: 'attachment; filename="../../etc/passwd"' });
  assert.equal(slash, "_.._etc_passwd");
  // ヘッダ上は filename="a\\b.txt"（引用符内のバックスラッシュはエスケープ）
  const back = resolveDownloadFilename({ contentDisposition: 'attachment; filename="a\\\\b.txt"' });
  assert.equal(back, "a_b.txt");
  const control = resolveDownloadFilename({ contentDisposition: 'attachment; filename="a\u0001b\u007fc.txt"' });
  assert.equal(control, "abc.txt");
});

test("Windows の予約名（拡張子付きを含む）を回避する", () => {
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="CON.txt"' }), "_CON.txt");
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="nul"' }), "_nul");
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="COM1.tar.gz"' }), "_COM1.tar.gz");
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="lpt9"' }), "_lpt9");
});

test("末尾のドットと空白、先頭のドットを除く", () => {
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="name. . "' }), "name");
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename=".bashrc"' }), "bashrc");
  // 安全化の結果が空になれば fallback へ進む
  assert.equal(resolveDownloadFilename({ contentDisposition: 'attachment; filename="..."', fallback: "x" }), "x");
});

test("長い名前は200文字以内に切り、拡張子を残す", () => {
  const long = "a".repeat(300) + ".txt";
  const name = resolveDownloadFilename({ contentDisposition: `attachment; filename="${long}"` });
  assert.equal(name.length, 200);
  assert.ok(name.endsWith(".txt"));
});

test("不正な入力は例外を投げず fallback 経路へ進む", () => {
  assert.equal(resolveDownloadFilename(null), "download");
  assert.equal(resolveDownloadFilename(42), "download");
  assert.equal(
    resolveDownloadFilename({ contentDisposition: 123, url: "::bad url::", fallback: {} }),
    "download",
  );
  assert.equal(
    resolveDownloadFilename({ contentDisposition: "attachment; filename*=ISO-8859-1''%E9.txt", fallback: "f.bin" }),
    "f.bin",
  );
  assert.equal(
    resolveDownloadFilename({ contentDisposition: "attachment; filename*=UTF-8''%E9", fallback: "f.bin" }),
    "f.bin",
  );
});

test("拡張子が無い時だけ contentType から補う", () => {
  assert.equal(
    resolveDownloadFilename({ url: "https://example.com/download/123", contentType: "image/png; charset=binary" }),
    "123.png",
  );
  assert.equal(resolveDownloadFilename({ fallback: "notes", contentType: "text/plain;charset=utf-8" }), "notes.txt");
  assert.equal(resolveDownloadFilename({ fallback: "page", contentType: "application/json" }), "page.json");
  assert.equal(resolveDownloadFilename({ fallback: "pic", contentType: "image/jpeg" }), "pic.jpg");
  assert.equal(resolveDownloadFilename({ fallback: "doc", contentType: "application/pdf" }), "doc.pdf");
  // 既に拡張子がある時、対応しない型の時は変更しない
  assert.equal(resolveDownloadFilename({ fallback: "a.csv", contentType: "application/json" }), "a.csv");
  assert.equal(resolveDownloadFilename({ fallback: "blob", contentType: "application/octet-stream" }), "blob");
});
