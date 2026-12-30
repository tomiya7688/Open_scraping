import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { createSharedBudget, ExecutionJournal } from "@open-scraping/core";
import { fetchAcquisition } from "../dist/index.js";

// 応答の組み立て（平文 HTTP/1.1）
const res = (line, body = "", extra = "") =>
  `HTTP/1.1 ${line}\r\n${extra}Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
const R_200 = res("200 OK", "ok");
const R_403 = res("403 Forbidden");
const R_404 = res("404 Not Found");
const R_451 = res("451 Unavailable For Legal Reasons");
const R_503 = res("503 Service Unavailable");

// 候補の経路。a が先、b が次に選ばれる
const ROUTES = [
  { id: "b", capabilities: ["http"], priority: 2, enabled: true },
  { id: "a", capabilities: ["http"], priority: 1, enabled: true },
];

// 127.0.0.1 の一時サーバーを立て、接続ごとに replies の次の応答を返す（null は無応答）。
// fn には fetchAcquisition の基本の入力と、受けた要求の一覧を渡す。外部へは出ない
async function withServer(replies, fn) {
  const sockets = new Set();
  const requests = [];
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
    s.on("close", () => sockets.delete(s));
    let got = "";
    s.on("data", (d) => {
      got += d.toString("latin1");
      if (!got.includes("\r\n\r\n")) return;
      const reply = replies[Math.min(requests.length, replies.length - 1)];
      requests.push(got);
      if (reply !== null) s.end(reply);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  // TLS を省いた接続関数（connectVerifiedTarget と同じ形の結果を返す）
  const connect = async (target) => {
    const socket = net.connect(target.port, "127.0.0.1");
    socket.on("error", () => {});
    await new Promise((r) => socket.once("connect", r));
    return { ok: true, socket, address: "127.0.0.1" };
  };
  const base = {
    routes: ROUTES,
    required: ["http"],
    target: { host: "example.test", port, path: "/page" },
    timeoutMs: 3000,
    connect,
    sleep: async () => {},
  };
  try {
    return await fn(base, requests);
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
}

test("成功: 優先度の高い経路で取得し、予算を戻す", async () => {
  await withServer([R_200], async (base, requests) => {
    const budget = createSharedBudget(1);
    const r = await fetchAcquisition({ ...base, budget });
    assert.equal(r.ok, true);
    assert.equal(r.route, "a");
    assert.equal(r.response.status, 200);
    assert.equal(r.response.body.toString(), "ok");
    assert.equal(budget.remaining(), 1);
    assert.equal(requests.length, 1);
    assert.ok(requests[0].startsWith(`GET /page HTTP/1.1\r\nHost: example.test:${base.target.port}\r\n`));
  });
});

test("403 は blocked として記録し、次の経路で成功する。ジャーナルは2件だけ", async () => {
  await withServer([R_403, R_200], async (base, requests) => {
    const log = new ExecutionJournal(() => 0);
    const appended = [];
    const append = log.append.bind(log);
    log.append = (...args) => {
      const result = append(...args);
      appended.push({ args, ok: result.ok });
      return result;
    };
    const r = await fetchAcquisition({ ...base, journal: { log, nodeId: "fetch" } });
    assert.equal(r.ok, true);
    assert.equal(r.route, "b");
    assert.equal(requests.length, 2);
    assert.deepEqual(appended, [
      { args: ["started", "fetch"], ok: true },
      {
        args: [
          "completed",
          "fetch",
          { status: 200, attempts: 1, routeId: "b", routeFailures: [{ routeId: "a", reason: "blocked" }] },
        ],
        ok: true,
      },
    ]);
    assert.deepEqual(ROUTES.map((x) => x.enabled), [true, true]);
  });
});

test("全経路が失敗したら no_route と経路ごとの理由を返す（451 は blocked、404 は http_error）", async () => {
  await withServer([R_451, R_404], async (base, requests) => {
    const r = await fetchAcquisition(base);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_route");
    assert.deepEqual(r.routeFailures, [
      { routeId: "a", reason: "blocked" },
      { routeId: "b", reason: "http_error" },
    ]);
    assert.equal(requests.length, 2);
  });
});

test("予算切れなら接続せずに budget_exhausted で止まる", async () => {
  await withServer([R_200], async (base, requests) => {
    const budget = createSharedBudget(1);
    budget.reserve(1);
    const r = await fetchAcquisition({ ...base, budget });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "budget_exhausted");
    assert.deepEqual(r.routeFailures, []);
    assert.equal(requests.length, 0);
    // 予約できなかった分を解放して、他の処理の予約を消してはならない
    assert.equal(budget.remaining(), 0);
  });
});

test("503 は decideRetry に従い同じ経路で再試行する。待機中は予算を持たない", async () => {
  await withServer([res("503 Busy", "", "Retry-After: 2\r\n"), R_503, R_200], async (base) => {
    const budget = createSharedBudget(1);
    const waits = [];
    const sleep = async (ms) => waits.push([ms, budget.remaining()]);
    const r = await fetchAcquisition({ ...base, budget, sleep, now: () => 0, baseDelayMs: 10 });
    assert.equal(r.ok, true);
    assert.equal(r.route, "a");
    assert.deepEqual(waits, [[2000, 1], [20, 1]]);
  });
});

test("応答が無ければ timeout として記録する", async () => {
  await withServer([null], async (base) => {
    const r = await fetchAcquisition({ ...base, routes: [ROUTES[0]], timeoutMs: 50, maxAttempts: 1 });
    assert.equal(r.ok, false);
    assert.deepEqual(r.routeFailures, [{ routeId: "b", reason: "timeout" }]);
  });
});

test("許可の無い接続先は、既定の接続関数で拒否され、経路の失敗にしない", async () => {
  await withServer([R_200], async (base, requests) => {
    const { connect: _unused, ...rest } = base;
    const r = await fetchAcquisition({ ...rest, target: { host: "127.0.0.1", port: base.target.port } });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "destination_denied");
    assert.deepEqual(r.routeFailures, []);
    assert.equal(requests.length, 0);
  });
});

test("機能を満たす経路が無ければ no_route になる", async () => {
  await withServer([R_200], async (base, requests) => {
    const r = await fetchAcquisition({ ...base, required: ["browser"] });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_route");
    assert.match(r.detail, /browser/);
    assert.equal(requests.length, 0);
  });
});

test("不正な入力と注入関数の例外でも、例外を投げない", async () => {
  await withServer([R_200], async (base) => {
    const invalid = [
      undefined,
      { ...base, routes: null },
      { ...base, timeoutMs: 0 },
      { ...base, target: { host: "example.test/x", port: 443 } },
      { ...base, target: { ...base.target, path: "page" } },
    ];
    for (const options of invalid) {
      const r = await fetchAcquisition(options);
      assert.equal(r.ok, false);
      assert.equal(r.reason, "invalid_input");
    }
    const budget = createSharedBudget(1);
    const connect = async () => {
      throw new Error("boom");
    };
    const r = await fetchAcquisition({ ...base, budget, connect });
    assert.equal(r.reason, "internal_error");
    assert.equal(budget.remaining(), 1);
  });
});

test("target.path に空白・改行・制御文字があれば、要求を送らず invalid_input にする", async () => {
  await withServer([R_200], async (base, requests) => {
    const paths = ["/a\r\nX-Injected: 1", "/a b", "/a\tb", "/a\u0000b", "/a\u007fb"];
    for (const path of paths) {
      const r = await fetchAcquisition({ ...base, target: { ...base.target, path } });
      assert.equal(r.ok, false);
      assert.equal(r.reason, "invalid_input");
    }
    assert.equal(requests.length, 0);
  });
});

test("target.host に空白・タブ・改行があれば、URL が黙って除く前に invalid_input にする", async () => {
  await withServer([R_200], async (base, requests) => {
    const hosts = ["example.test\r\nX-Injected: 1", "example.test\t", " example.test", "exa\nmple.test"];
    for (const host of hosts) {
      const r = await fetchAcquisition({ ...base, target: { host, port: base.target.port } });
      assert.equal(r.ok, false);
      assert.equal(r.reason, "invalid_input");
    }
    assert.equal(requests.length, 0);
  });
});

test("接続先の許可の拒否（no_eligible_address）は destination_denied として止め、予算を解放する", async () => {
  await withServer([R_200], async (base, requests) => {
    const budget = createSharedBudget(1);
    let calls = 0;
    const connect = async () => {
      calls += 1;
      return { ok: false, reason: "no_eligible_address", detail: "許可されたアドレスがありません", failures: [] };
    };
    const r = await fetchAcquisition({ ...base, budget, connect });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "destination_denied");
    assert.deepEqual(r.routeFailures, []);
    assert.equal(calls, 1);
    assert.equal(requests.length, 0);
    assert.equal(budget.remaining(), 1);
  });
});

test("予算の解放が例外を投げても、成功した応答は成功のまま返す", async () => {
  await withServer([R_200], async (base) => {
    const real = createSharedBudget(1);
    const budget = {
      reserve: (cost) => real.reserve(cost),
      release() {
        throw new Error("release failed");
      },
    };
    const r = await fetchAcquisition({ ...base, budget });
    assert.equal(r.ok, true);
    assert.equal(r.route, "a");
    assert.equal(r.response.status, 200);
    assert.equal(r.response.body.toString(), "ok");
  });
});

test("Retry-After が極端に大きくても、待機は 3600000 ミリ秒で切る", async () => {
  await withServer([res("503 Busy", "", "Retry-After: 99999999999\r\n"), R_200], async (base) => {
    const waits = [];
    const sleep = async (ms) => waits.push(ms);
    const r = await fetchAcquisition({ ...base, sleep, now: () => 0 });
    assert.equal(r.ok, true);
    assert.equal(r.route, "a");
    assert.deepEqual(waits, [3600000]);
  });
});
