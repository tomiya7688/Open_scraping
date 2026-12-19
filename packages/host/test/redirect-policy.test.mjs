import assert from "node:assert/strict";
import test from "node:test";

import { authorizeRedirectHop } from "../dist/index.js";

const base = {
  from: "https://a.example/start",
  location: "/next",
  hopIndex: 0,
  deadlineMs: 1000,
  nowMs: 0,
  grantedOrigins: ["https://a.example"],
  visited: ["https://a.example/start"]
};

test("相対Locationを解決して許可する", () => {
  const r = authorizeRedirectHop(base);
  assert.deepEqual(r, { ok: true, next: "https://a.example/next", dropCredentials: false });
});

test("上限・期限・不正URL・未許可origin・ループを拒否する", () => {
  assert.equal(authorizeRedirectHop({ ...base, hopIndex: 5 }).reason, "redirect_limit");
  assert.equal(authorizeRedirectHop({ ...base, maxHops: 2, hopIndex: 2 }).reason, "redirect_limit");
  assert.equal(authorizeRedirectHop({ ...base, nowMs: 1000 }).reason, "deadline_exceeded");
  assert.equal(authorizeRedirectHop({ ...base, location: "ftp://a.example/x" }).reason, "scheme_not_allowed");
  assert.equal(authorizeRedirectHop({ ...base, location: "https://u@a.example/" }).reason, "userinfo_forbidden");
  assert.equal(authorizeRedirectHop({ ...base, location: "https://b.example/" }).reason, "origin_not_granted");
  assert.equal(authorizeRedirectHop({ ...base, location: "/start" }).reason, "redirect_loop");
});

test("credentialScope: originとpathPrefixが一致するときだけ保持する", () => {
  const credentialScope = { origin: "https://a.example", pathPrefix: "/app/" };
  const granted = ["https://a.example", "https://b.example"];
  const run = (location) => authorizeRedirectHop({ ...base, grantedOrigins: granted, credentialScope, location });
  assert.equal(run("/app/x").dropCredentials, false);
  assert.equal(run("/other").dropCredentials, true);
  assert.equal(run("/other").ok, true);
  assert.equal(run("https://b.example/app/x").dropCredentials, true);
});

test("ポート違いは別originとして扱う", () => {
  const r = authorizeRedirectHop({ ...base, location: "https://a.example:8443/x" });
  assert.equal(r.reason, "origin_not_granted");
  const ok = authorizeRedirectHop({
    ...base,
    location: "https://a.example:8443/app/x",
    grantedOrigins: ["https://a.example", "https://a.example:8443"],
    credentialScope: { origin: "https://a.example", pathPrefix: "/app/" }
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.dropCredentials, true);
});
