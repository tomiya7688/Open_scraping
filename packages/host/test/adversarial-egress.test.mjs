import assert from "node:assert/strict";
import { isIPv4, isIPv6 } from "node:net";
import test from "node:test";

import { classifyAddress, findAllowance, normalizeTargetUrl, resolveEligibleAddresses } from "../dist/index.js";

const NOW = 1_000_000;
const PUBLIC_IP = "93.184.216.34";

/*
{
  "責務": "テスト用の名前解決関数を作る（DNS を模擬する）",
  "処理": "dnsMap に登録されたホスト名はその候補を返す。IPリテラルはそのアドレス自身を返す。それ以外は ENOTFOUND として失敗させる",
  "引数": "dnsMap: ホスト名 → アドレス配列 の対応表",
  "戻り値": "dns.promises.lookup(all:true) 互換の非同期関数"
}
*/
function makeLookup(dnsMap = {}) {
  return async (host) => {
    if (Object.hasOwn(dnsMap, host)) {
      return dnsMap[host].map((address) => ({ address, family: isIPv6(address) ? 6 : 4 }));
    }
    if (isIPv4(host) || isIPv6(host)) return [{ address: host, family: isIPv6(host) ? 6 : 4 }];
    throw new Error(`ENOTFOUND ${host}`);
  };
}

/*
{
  "責務": "URL を正規化から名前解決・許可判定まで通し、接続が拒否されるかを返す（実際の判定経路）",
  "処理": "normalizeTargetUrl が失敗すれば拒否。成功すれば resolveEligibleAddresses で解決先を絞り、許可アドレスが0件なら拒否",
  "引数": "url: 入力URL, dnsMap: 模擬DNS",
  "戻り値": "拒否されれば true、接続してよければ false"
}
*/
async function isBlockedByPipeline(url, dnsMap = {}) {
  const normalized = normalizeTargetUrl(url);
  if (!normalized.ok) return true;
  const resolved = await resolveEligibleAddresses(normalized.target, {}, { lookup: makeLookup(dnsMap) });
  return !resolved.ok;
}

/*
{
  "責務": "テスト用の許可1件を作る",
  "処理": "期限は現在+1時間、ホスト example.com、ポート443、スキーム https の許可を返す",
  "引数": "なし",
  "戻り値": "DestinationAllowance 相当のオブジェクト"
}
*/
function baseAllowance() {
  return { hostname: "example.com", expiresAtMs: NOW + 3_600_000, ports: [443], schemes: ["https"] };
}

// 目的: 10進・16進・8進のIP表記が、正規化の段階か解決後の判定で拒否されること
test("10進・16進・8進のIP表記は拒否される", async () => {
  for (const url of [
    "http://2130706433/",
    "http://0x7f000001/",
    "http://0177.0.0.1/",
    "http://0x7f.1/",
    "http://0x7f000001./",
    "http://0177.0.0.1./",
  ]) {
    assert.equal(normalizeTargetUrl(url).ok, false, url);
    assert.equal(await isBlockedByPipeline(url), true, url);
  }
});

// 目的: 全角ドット・全角数字・パーセント符号化で127.0.0.1を隠した入力が、解決後の実IPで拒否されること
test("全角・パーセント符号化で隠したループバックは実IPで拒否される", async () => {
  for (const url of ["http://127。0。0。1/", "http://１２７.0.0.1/", "http://%31%32%37.0.0.1/"]) {
    assert.equal(await isBlockedByPipeline(url), true, url);
  }
});

// 目的: IPv6のループバック・IPv4-mapped IPv6（ループバック・リンクローカル）が非公開と判定されること
test("IPv6ループバックとIPv4-mapped IPv6は拒否される", async () => {
  assert.equal(classifyAddress("::1").public, false);
  assert.equal(classifyAddress("::ffff:127.0.0.1").public, false);
  assert.equal(classifyAddress("::ffff:169.254.169.254").public, false);
  for (const url of [
    "http://[::1]/",
    "http://[0:0:0:0:0:0:0:1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:169.254.169.254]/",
  ]) {
    assert.equal(await isBlockedByPipeline(url), true, url);
  }
});

// 目的: リンクローカル（169.254.169.254 のメタデータ宛て）が拒否されること
test("リンクローカル 169.254.169.254 は拒否される", async () => {
  assert.equal(classifyAddress("169.254.169.254").public, false);
  assert.equal(await isBlockedByPipeline("http://169.254.169.254/"), true);
  assert.equal(await isBlockedByPipeline("https://169.254.169.254/latest/meta-data/"), true);
});

// 目的: プライベート範囲（10.x、172.16-31、192.168.x）が拒否され、その外側の境界は許可されること
test("プライベート範囲は拒否し、境界の外は許可する", async () => {
  for (const address of ["10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.0.1", "192.168.255.255"]) {
    assert.equal(classifyAddress(address).public, false, address);
    assert.equal(await isBlockedByPipeline(`http://${address}/`), true, address);
  }
  for (const address of ["172.15.255.255", "172.32.0.1", "11.0.0.1"]) {
    assert.equal(classifyAddress(address).public, true, address);
  }
});

// 目的: userinfo（@）を含むURLが、宛先を偽装する形でも拒否されること
test("userinfo付きURLは拒否される", async () => {
  for (const url of [
    "http://user@127.0.0.1/",
    "http://user:pw@127.0.0.1/",
    "https://example.com@127.0.0.1/",
    "http://example.com%2F@127.0.0.1/",
    "http://127.0.0.1\\@example.com/",
  ]) {
    assert.equal(await isBlockedByPipeline(url, { "example.com": [PUBLIC_IP] }), true, url);
  }
  assert.equal(normalizeTargetUrl("http://user@127.0.0.1/").reason, "userinfo_forbidden");
});

// 目的: 末尾ドット付きのホスト（localhost.）が、ループバックへ解決されるなら拒否されること
test("末尾ドット付きのlocalhostは拒否される", async () => {
  const dns = { "localhost.": ["127.0.0.1"], localhost: ["127.0.0.1"] };
  assert.equal(await isBlockedByPipeline("http://localhost./", dns), true);
  assert.equal(normalizeTargetUrl("http://127.0.0.1./").reason, "ambiguous_host");
});

// 目的: 大文字小文字の違いで判定が変わらないこと（ホスト・スキームとも同じ先として扱う）
test("大文字小文字の違いで判定が変わらない", async () => {
  const dns = { localhost: ["127.0.0.1"], "example.com": [PUBLIC_IP] };
  assert.equal(await isBlockedByPipeline("http://LOCALHOST/", dns), true);
  assert.equal(await isBlockedByPipeline("HTTP://127.0.0.1/"), true);
  assert.equal(await isBlockedByPipeline("HTTPS://EXAMPLE.COM/", dns), false);
  assert.deepEqual(findAllowance([baseAllowance()], "EXAMPLE.com", 443, "HTTPS", NOW)?.hostname, "example.com");
});

// 目的: ポート番号が許可範囲と異なる場合に、別の接続先として扱われること
test("ポート番号の違いは許可の一致に使われる", () => {
  assert.equal(normalizeTargetUrl("https://example.com:8443/").target.port, 8443);
  assert.equal(normalizeTargetUrl("https://example.com/").target.port, 443);
  assert.equal(findAllowance([baseAllowance()], "example.com", 8443, "https", NOW), null);
  assert.notEqual(findAllowance([baseAllowance()], "example.com", 443, "https", NOW), null);
  assert.equal(normalizeTargetUrl("http://127.0.0.1:99999/").ok, false);
});

// 目的: http/https 以外のスキーム（file:、ftp:、data:）が拒否されること
test("http/https以外のスキームは拒否される", () => {
  for (const url of ["file:///etc/passwd", "FILE:///etc/passwd", "ftp://example.com/", "data:text/plain,hi"]) {
    assert.equal(normalizeTargetUrl(url).reason, "scheme_not_allowed", url);
  }
  assert.equal(findAllowance([baseAllowance()], "example.com", 443, "ftp", NOW), null);
});

// 目的: 対照として、公開先への通常のhttps接続は拒否されないこと（過剰拒否の検出）
test("対照: 公開先への通常接続は拒否されない", async () => {
  assert.equal(await isBlockedByPipeline("https://example.com/", { "example.com": [PUBLIC_IP] }), false);
  assert.equal(await isBlockedByPipeline("http://93.184.216.34:8080/"), false);
});

// 目的: IPv4互換・SIIT埋め込み表記のループバックが非公開と判定されること
test("IPv4互換・SIIT表記のループバックは非公開と判定される", () => {
  assert.equal(classifyAddress("::127.0.0.1").public, false, "::127.0.0.1");
  assert.equal(classifyAddress("::ffff:0:127.0.0.1").public, false, "::ffff:0:127.0.0.1");
});
