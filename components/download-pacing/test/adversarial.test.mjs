import assert from "node:assert/strict";
import test from "node:test";

import { nextAllowedAt, recordRequest } from "../download-pacing.mjs";

// 目的: 最小間隔の合計が有限数を超える極端な値でも、例外を投げず有限な許可時刻を返すこと（ok:false も可）
test("極端な最小間隔でも例外なく有限な結果を返す", () => {
  const r = nextAllowedAt({
    host: "example.com",
    lastRequestAt: Number.MAX_VALUE,
    minIntervalMs: Number.MAX_VALUE,
    nowMs: 0,
  });
  if (r.ok) {
    assert.ok(Number.isFinite(r.allowedAt), String(r.allowedAt));
    assert.ok(Number.isFinite(r.waitMs), String(r.waitMs));
  }
});

// 目的: host が空・空白のみ・非文字列、または引数なしのとき host_invalid を返すこと
test("host の不正と引数なしは host_invalid になる", () => {
  for (const host of ["", "   ", null, undefined, 42]) {
    assert.deepEqual(nextAllowedAt({ host, nowMs: 0, minIntervalMs: 0 }), { ok: false, reason: "host_invalid" });
  }
  assert.deepEqual(nextAllowedAt(), { ok: false, reason: "host_invalid" });
});

// 目的: lastRequestAt が文字列・NaN・Infinity のとき、例外なく last_request_at_invalid を返すこと
test("lastRequestAt の型違いと非有限値は last_request_at_invalid になる", () => {
  for (const lastRequestAt of ["100", NaN, Infinity]) {
    assert.deepEqual(
      nextAllowedAt({ host: "h", lastRequestAt, minIntervalMs: 1000, nowMs: 0 }),
      { ok: false, reason: "last_request_at_invalid" },
      String(lastRequestAt),
    );
  }
});

// 目的: 最小間隔が負・Infinity・文字列のとき min_interval_invalid になること
test("minIntervalMs の不正値は min_interval_invalid になる", () => {
  for (const minIntervalMs of [-1, Infinity, "1000", undefined]) {
    assert.deepEqual(
      nextAllowedAt({ host: "h", lastRequestAt: 0, minIntervalMs, nowMs: 0 }),
      { ok: false, reason: "min_interval_invalid" },
      String(minIntervalMs),
    );
  }
});

// 目的: 前回要求が未来の時刻（時計の逆行）でも、待ち時間が負にならないこと
test("時計が逆行しても待ち時間は負にならない", () => {
  const r = nextAllowedAt({ host: "h", lastRequestAt: 5000, minIntervalMs: 1000, nowMs: 1000 });
  assert.equal(r.ok, true);
  assert.ok(r.waitMs >= 0, String(r.waitMs));
});

// 目的: recordRequest が log の不正（null・非配列）と entry の不正（null）を例外なく返すこと
test("recordRequest の log と entry の不正は理由付きで返る", () => {
  assert.deepEqual(recordRequest(null, { url: "https://a.test/", requestedAt: 0, status: 200 }), { ok: false, reason: "log_not_array" });
  assert.deepEqual(recordRequest([], null), { ok: false, reason: "entry_not_object" });
  assert.deepEqual(recordRequest([]), { ok: false, reason: "entry_not_object" });
});

// 目的: 対象外のスキーマ（file・javascript）と status の境界外・文字列・小数を拒否し、null の応答は受け入れること
test("recordRequest のスキーマと status の境界値を正しく判定する", () => {
  const base = { requestedAt: 0 };
  assert.equal(recordRequest([], { ...base, url: "file:///etc/passwd", status: 200 }).reason, "url_scheme_unsupported");
  assert.equal(recordRequest([], { ...base, url: "javascript:alert(1)", status: 200 }).reason, "url_scheme_unsupported");
  for (const status of [99, 600, 200.5, "200"]) {
    assert.equal(recordRequest([], { ...base, url: "https://a.test/", status }).reason, "status_invalid", String(status));
  }
  const ok = recordRequest([], { ...base, url: "https://a.test/", status: null });
  assert.equal(ok.ok, true);
});

// 目的: 10万件の記録がある log に追加しても例外なく、元の配列を変えずに件数だけ増えること
test("10万件の log に追加しても元の配列は変わらない", () => {
  const log = Object.freeze(Array.from({ length: 100_000 }, (_, i) => ({ i })));
  const r = recordRequest(log, { url: "HTTP://EXAMPLE.com:8080/x", requestedAt: 1, status: 200 });
  assert.equal(r.ok, true);
  assert.equal(r.log.length, 100_001);
  assert.equal(log.length, 100_000);
  assert.equal(r.log[100_000].host, "example.com");
});
