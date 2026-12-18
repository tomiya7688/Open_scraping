import assert from "node:assert/strict";
import test from "node:test";

import { classifyAddress, filterEligibleAddresses, normalizeTargetUrl } from "../dist/index.js";

test("正常なhttps URLを正規化する", () => {
  const r = normalizeTargetUrl("HTTPS://Example.COM/a?b=1");
  assert.equal(r.ok, true);
  assert.deepEqual(r.target, { scheme: "https", hostname: "example.com", port: 443, href: "https://example.com/a?b=1" });
  assert.equal(normalizeTargetUrl("http://example.com:8080/").target.port, 8080);
  assert.equal(normalizeTargetUrl("http://93.184.216.34/").ok, true);
  assert.equal(normalizeTargetUrl("https://[2606:4700:4700::1111]/").ok, true);
});

test("IDNをpunycodeへ変換する", () => {
  assert.equal(normalizeTargetUrl("https://bücher.example/").target.hostname, "xn--bcher-kva.example");
});

test("拒否ケース", () => {
  const reason = (u, o) => normalizeTargetUrl(u, o).reason;
  assert.equal(reason("ftp://example.com/"), "scheme_not_allowed");
  assert.equal(reason("file:///etc/passwd"), "scheme_not_allowed");
  assert.equal(reason("https://example.com/", { allowedSchemes: ["http"] }), "scheme_not_allowed");
  assert.equal(reason("https://user:pw@example.com/"), "userinfo_forbidden");
  assert.equal(reason("https://example.com@evil.test/"), "userinfo_forbidden");
  assert.equal(reason("http://2130706433/"), "ambiguous_host");
  assert.equal(reason("http://0x7f000001/"), "ambiguous_host");
  assert.equal(reason("http://127.1/"), "ambiguous_host");
  assert.equal(reason("http://0177.0.0.1/"), "ambiguous_host");
  assert.equal(reason("http://0x7f.0.0.1:8080/"), "ambiguous_host");
  assert.equal(reason("https:///path"), "empty_host");
  assert.equal(reason("https://exa mple.com/"), "forbidden_chars");
  assert.equal(reason("https://example.com/\n"), "forbidden_chars");
  assert.equal(reason("not a url"), "forbidden_chars");
  assert.equal(reason("nourl"), "invalid_url");
});

test("非公開IPv4範囲", () => {
  for (const a of ["0.1.2.3", "10.1.1.1", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.0.0.1", "192.0.2.1", "192.168.1.1", "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1",
    "224.0.0.1", "240.0.0.1", "255.255.255.255"]) {
    assert.equal(classifyAddress(a).public, false, a);
  }
  for (const a of ["93.184.216.34", "172.32.0.1", "100.128.0.1", "198.20.0.1", "8.8.8.8"]) {
    assert.equal(classifyAddress(a).public, true, a);
  }
});

test("非公開IPv6範囲と公開アドレス", () => {
  for (const a of ["::", "::1", "fc00::1", "fd12::1", "fe80::1", "febf::1", "ff02::1", "2001:db8::1", "100::1"]) {
    assert.equal(classifyAddress(a).public, false, a);
  }
  assert.equal(classifyAddress("2606:4700:4700::1111").public, true);
  assert.equal(classifyAddress("100:0:0:1::1").public, true);
});

test("IPv4-mapped と NAT64 は埋め込みIPv4で判定する", () => {
  assert.equal(classifyAddress("::ffff:127.0.0.1").public, false);
  assert.equal(classifyAddress("::ffff:7f00:1").public, false);
  assert.equal(classifyAddress("64:ff9b::7f00:1").public, false);
  assert.equal(classifyAddress("::ffff:93.184.216.34").public, true);
  assert.equal(classifyAddress("64:ff9b::5db8:d822").public, true);
});

test("不正なアドレスは invalid", () => {
  for (const a of ["", "abc", "1.2.3", "256.1.1.1", "::1%eth0", "1::2::3"]) {
    assert.deepEqual(classifyAddress(a), { public: false, category: "invalid" }, a);
  }
});

test("filterEligibleAddresses: grantなしは非公開を除外", () => {
  assert.deepEqual(filterEligibleAddresses(["10.0.0.1", "93.184.216.34", "::1"], {}).eligible, ["93.184.216.34"]);
  assert.deepEqual(filterEligibleAddresses(["10.0.0.1"], undefined).eligible, []);
});

test("filterEligibleAddresses: CIDR許可と入力順保持", () => {
  const r = filterEligibleAddresses(
    ["192.168.1.5", "93.184.216.34", "10.0.0.1", "fd00::5", "192.168.2.5", "bad"],
    { allowedCidrs: ["192.168.1.0/24", "fd00::/8"] }
  );
  assert.deepEqual(r.eligible, ["192.168.1.5", "93.184.216.34", "fd00::5"]);
  assert.deepEqual(r.invalidCidrs, []);
});

test("filterEligibleAddresses: 不正CIDRは無視して invalidCidrs に記録する", () => {
  const r = filterEligibleAddresses(["10.0.0.1", "10.1.0.1"], { allowedCidrs: ["10.0.0.0/33", "garbage", "10.1.0.0/16"] });
  assert.deepEqual(r.eligible, ["10.1.0.1"]);
  assert.deepEqual(r.invalidCidrs, ["10.0.0.0/33", "garbage"]);
});
