import { isIPv4, isIPv6 } from "node:net";

/*
{
  "責務": "normalizeTargetUrl の正規化結果（成功）を表す",
  "フィールド": "scheme, hostname(小文字・IDNA変換後), port(省略時は既定ポート), href"
}
*/
export interface NormalizedTarget {
  scheme: string;
  hostname: string;
  port: number;
  href: string;
}

/*
{
  "責務": "normalizeTargetUrl の結果。成功時は target、失敗時は理由コードを持つ",
  "フィールド": "ok, target または reason"
}
*/
export type NormalizeTargetResult =
  | { ok: true; target: NormalizedTarget }
  | { ok: false; reason: NormalizeRejectReason };

/*
{
  "責務": "URL拒否の理由コード",
  "補足": "invalid_url=解析不能, forbidden_chars=制御文字・空白, scheme_not_allowed=許可外scheme, userinfo_forbidden=@を含む, empty_host=空ホスト, ambiguous_host=曖昧なIPv4表現"
}
*/
export type NormalizeRejectReason =
  | "invalid_url"
  | "forbidden_chars"
  | "scheme_not_allowed"
  | "userinfo_forbidden"
  | "empty_host"
  | "ambiguous_host";

const DEFAULT_PORTS: Record<string, number> = { https: 443, http: 80, ftp: 21, ws: 80, wss: 443 };

/*
{
  "責務": "入力の生ホスト部が、数字のみで構成される非標準IPv4表現かを判定する",
  "処理": "10進/16進/省略形/先頭0を含む数字ラベルのみの表記で、4分割の標準10進(先頭0なし, 0-255)以外なら true",
  "引数": "rawHost: 入力から切り出した生ホスト（ポートを除く）",
  "戻り値": "曖昧なら true"
}
*/
function isAmbiguousNumericHost(rawHost: string): boolean {
  const host = rawHost.endsWith(".") ? rawHost.slice(0, -1) : rawHost;
  if (!/^(0x[0-9a-f]*|\d+)(\.(0x[0-9a-f]*|\d+))*$/i.test(host)) return false;
  const parts = host.split(".");
  if (rawHost.endsWith(".")) return true;
  if (parts.length !== 4) return true;
  return !parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
}

/*
{
  "責務": "通信先URLを検証し正規化する（SSRF対策の手順1）",
  "処理": "制御文字・空白、scheme、userinfo、曖昧なIPv4表現、空ホストを拒否し、WHATWG URLで正規化する",
  "引数": "input: URL文字列, options.allowedSchemes: 許可scheme（既定 https, http）",
  "戻り値": "{ ok:true, target } または { ok:false, reason }。例外は投げない"
}
*/
export function normalizeTargetUrl(
  input: string,
  options: { allowedSchemes?: string[] } = {}
): NormalizeTargetResult {
  const allowed = (options.allowedSchemes ?? ["https", "http"]).map((s) => s.toLowerCase());
  // 制御文字・空白を含む入力は解析前に拒否する
  if (/[\u0000-\u0020\u007f-\u009f]/.test(input)) return { ok: false, reason: "forbidden_chars" };
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  const scheme = url.protocol.slice(0, -1);
  if (!allowed.includes(scheme)) return { ok: false, reason: "scheme_not_allowed" };
  // スラッシュが2本ちょうどで始まらない入力（https:///path 等）は、WHATWGが別ホストへ解釈するため拒否する
  if (!/^[^:]*:\/\/[^/\\]/.test(input)) return { ok: false, reason: "empty_host" };
  const afterScheme = input.slice(input.indexOf(":") + 1).replace(/^[/\\]+/, "");
  const authority = afterScheme.split(/[/\\?#]/)[0] ?? "";
  if (authority.includes("@") || url.username !== "" || url.password !== "") {
    return { ok: false, reason: "userinfo_forbidden" };
  }
  if (url.hostname === "") return { ok: false, reason: "empty_host" };
  // 角括弧付き(IPv6)以外は、末尾のポートを除いた生ホストで曖昧表現を検査する
  if (!authority.startsWith("[")) {
    const rawHost = authority.replace(/:\d*$/, "");
    if (rawHost === "") return { ok: false, reason: "empty_host" };
    if (isAmbiguousNumericHost(rawHost)) return { ok: false, reason: "ambiguous_host" };
  }
  const port = url.port !== "" ? Number(url.port) : (DEFAULT_PORTS[scheme] ?? 0);
  return { ok: true, target: { scheme, hostname: url.hostname.toLowerCase(), port, href: url.href } };
}

/*
{
  "責務": "アドレス判定の結果",
  "フィールド": "public: 公開アドレスか, category: 分類名（invalid は不正な文字列）"
}
*/
export interface AddressClassification {
  public: boolean;
  category: string;
}

const IPV4_PRIVATE: Array<[string, number, string]> = [
  ["0.0.0.0", 8, "this-network"],
  ["10.0.0.0", 8, "private"],
  ["100.64.0.0", 10, "shared-address"],
  ["127.0.0.0", 8, "loopback"],
  ["169.254.0.0", 16, "link-local"],
  ["172.16.0.0", 12, "private"],
  ["192.0.0.0", 24, "ietf-protocol"],
  ["192.0.2.0", 24, "documentation"],
  ["192.168.0.0", 16, "private"],
  ["198.18.0.0", 15, "benchmark"],
  ["198.51.100.0", 24, "documentation"],
  ["203.0.113.0", 24, "documentation"],
  ["224.0.0.0", 4, "multicast"],
  ["240.0.0.0", 4, "reserved"]
];

/*
{
  "責務": "IPv4文字列を32bit整数へ変換する",
  "引数": "address: IPv4文字列（isIPv4 検証済み）",
  "戻り値": "符号なし32bit整数"
}
*/
function ipv4ToInt(address: string): number {
  return address.split(".").reduce((acc, p) => acc * 256 + Number(p), 0);
}

/*
{
  "責務": "IPv6文字列を16バイトへ展開する",
  "処理": ":: 省略と末尾の埋め込みIPv4を展開する。不正なら null",
  "引数": "address: IPv6文字列",
  "戻り値": "長さ16の数値配列 または null"
}
*/
function ipv6ToBytes(address: string): number[] | null {
  if (!isIPv6(address) || address.includes("%")) return null;
  let text = address;
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!isIPv4(tail)) return null;
    const v = ipv4ToInt(tail);
    text = `${text.slice(0, lastColon + 1)}${((v >>> 16) & 0xffff).toString(16)}:${(v & 0xffff).toString(16)}`;
  }
  const [head, rest, extra] = text.split("::");
  if (extra !== undefined) return null;
  const toGroups = (s: string | undefined): string[] => (s === undefined || s === "" ? [] : s.split(":"));
  const headGroups = toGroups(head);
  const restGroups = rest === undefined ? [] : toGroups(rest);
  const fill = 8 - headGroups.length - restGroups.length;
  if (rest === undefined ? fill !== 0 : fill < 1) return null;
  const groups = [...headGroups, ...Array<string>(rest === undefined ? 0 : fill).fill("0"), ...restGroups];
  const bytes: number[] = [];
  for (const g of groups) {
    const n = parseInt(g, 16);
    if (Number.isNaN(n)) return null;
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  return bytes.length === 16 ? bytes : null;
}

/*
{
  "責務": "IPv4の32bit整数を非公開範囲表で分類する",
  "引数": "value: 32bit整数",
  "戻り値": "AddressClassification"
}
*/
function classifyIpv4Int(value: number): AddressClassification {
  if (value === 0xffffffff) return { public: false, category: "broadcast" };
  for (const [base, bits, category] of IPV4_PRIVATE) {
    const size = 2 ** (32 - bits);
    if (Math.floor(value / size) === Math.floor(ipv4ToInt(base) / size)) {
      return { public: false, category };
    }
  }
  return { public: true, category: "public" };
}

/*
{
  "責務": "IPv4/IPv6アドレスが公開か非公開かを判定する（SSRF対策）",
  "処理": "IPv4-mapped・IPv4-compatible・SIIT・NAT64・6to4 は埋め込みIPv4で判定する。不正な文字列は例外にせず invalid を返す",
  "引数": "address: アドレス文字列",
  "戻り値": "{ public, category }"
}
*/
export function classifyAddress(address: string): AddressClassification {
  if (typeof address !== "string") return { public: false, category: "invalid" };
  if (isIPv4(address)) return classifyIpv4Int(ipv4ToInt(address));
  const parsed = ipv6ToBytes(address);
  if (parsed === null) return { public: false, category: "invalid" };
  const b = parsed;
  // 位置 i から4バイトを読み、埋め込みIPv4の32bit整数とする
  const embeddedAt = (i: number): number => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
  const zeroPrefix = (n: number): boolean => b.slice(0, n).every((x) => x === 0);
  if (zeroPrefix(15) && b[15]! === 0) return { public: false, category: "unspecified" };
  if (zeroPrefix(15) && b[15]! === 1) return { public: false, category: "loopback" };
  if (zeroPrefix(10) && b[10]! === 0xff && b[11]! === 0xff) {
    const r = classifyIpv4Int(embeddedAt(12));
    return { public: r.public, category: `ipv4-mapped:${r.category}` };
  }
  // IPv4互換 ::/96（::1 と :: は上で判定済み）。末尾4バイトのIPv4で判定する
  if (zeroPrefix(12)) {
    const r = classifyIpv4Int(embeddedAt(12));
    return { public: r.public, category: `ipv4-compatible:${r.category}` };
  }
  // SIIT 表記 ::ffff:0:0/96。末尾4バイトのIPv4で判定する
  if (zeroPrefix(8) && b[8]! === 0xff && b[9]! === 0xff && b[10]! === 0 && b[11]! === 0) {
    const r = classifyIpv4Int(embeddedAt(12));
    return { public: r.public, category: `ipv4-siit:${r.category}` };
  }
  if (b[0]! === 0x00 && b[1]! === 0x64 && b[2]! === 0xff && b[3]! === 0x9b && b.slice(4, 12).every((x) => x === 0)) {
    const r = classifyIpv4Int(embeddedAt(12));
    return { public: r.public, category: `nat64:${r.category}` };
  }
  // 6to4 2002::/16。2番目と3番目のブロック（バイト2〜5）のIPv4で判定する
  if (b[0]! === 0x20 && b[1]! === 0x02) {
    const r = classifyIpv4Int(embeddedAt(2));
    return { public: r.public, category: `6to4:${r.category}` };
  }
  if ((b[0]! & 0xfe) === 0xfc) return { public: false, category: "unique-local" };
  if (b[0]! === 0xfe && (b[1]! & 0xc0) === 0x80) return { public: false, category: "link-local" };
  if (b[0]! === 0xff) return { public: false, category: "multicast" };
  if (b[0]! === 0x20 && b[1]! === 0x01 && b[2]! === 0x0d && b[3]! === 0xb8) return { public: false, category: "documentation" };
  if (b[0]! === 0x01 && b.slice(1, 8).every((x) => x === 0)) return { public: false, category: "discard" };
  return { public: true, category: "public" };
}

/*
{
  "責務": "filterEligibleAddresses の結果",
  "フィールド": "eligible: 許可されたアドレス（入力順）, invalidCidrs: 不正のため無視したCIDR表記"
}
*/
export interface EligibleAddressesResult {
  eligible: string[];
  invalidCidrs: string[];
}

/*
{
  "責務": "CIDR表記を { バイト列, ビット長 } に解析する",
  "引数": "cidr: 'addr/bits' 形式の文字列",
  "戻り値": "解析結果 または 不正なら null"
}
*/
function parseCidr(cidr: string): { bytes: number[]; bits: number } | null {
  const m = /^([^/]+)\/(\d{1,3})$/.exec(cidr);
  if (m === null) return null;
  const bits = Number(m[2]!);
  if (isIPv4(m[1]!)) {
    if (bits > 32) return null;
    return { bytes: m[1]!.split(".").map(Number), bits };
  }
  const bytes = ipv6ToBytes(m[1]!);
  if (bytes === null || bits > 128) return null;
  return { bytes, bits };
}

/*
{
  "責務": "アドレスのバイト列がCIDRに含まれるかを判定する",
  "引数": "bytes: アドレス, cidr: 解析済みCIDR（同じ長さのみ一致）",
  "戻り値": "含まれれば true"
}
*/
function inCidr(bytes: number[], cidr: { bytes: number[]; bits: number }): boolean {
  if (bytes.length !== cidr.bytes.length) return false;
  for (let i = 0; i < cidr.bits; i += 1) {
    const mask = 0x80 >> i % 8;
    if ((bytes[Math.floor(i / 8)]! & mask) !== (cidr.bytes[Math.floor(i / 8)]! & mask)) return false;
  }
  return true;
}

/*
{
  "責務": "解決済みアドレスから、接続してよいものだけを残す（SSRF対策の手順3・4）",
  "処理": "公開アドレスは許可。非公開は grant.allowedCidrs のいずれかに含まれる場合のみ許可。不正なCIDRは例外にせず無視し invalidCidrs に記録する（テストで固定）",
  "引数": "addresses: アドレス文字列の配列, grant: { allowedCidrs? }",
  "戻り値": "{ eligible(入力順), invalidCidrs }"
}
*/
export function filterEligibleAddresses(
  addresses: string[],
  grant: { allowedCidrs?: string[] } = {}
): EligibleAddressesResult {
  const invalidCidrs: string[] = [];
  const cidrs: Array<{ bytes: number[]; bits: number }> = [];
  for (const raw of grant?.allowedCidrs ?? []) {
    const parsed = parseCidr(raw);
    if (parsed === null) invalidCidrs.push(raw);
    else cidrs.push(parsed);
  }
  const eligible = addresses.filter((address) => {
    if (classifyAddress(address).public) return true;
    const bytes = isIPv4(address) ? address.split(".").map(Number) : ipv6ToBytes(address);
    if (bytes === null) return false;
    return cidrs.some((c) => inCidr(bytes, c));
  });
  return { eligible, invalidCidrs };
}
