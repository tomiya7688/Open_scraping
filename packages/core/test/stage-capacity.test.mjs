import test from "node:test";
import assert from "node:assert/strict";
import { validateStageCapacity, STAGE_NAMES } from "../dist/index.js";

const ok = (stage) => ({ stage, capacity: 10, max_memory_bytes: 1048576, wait_timeout_ms: 1000 });
const all = () => STAGE_NAMES.map(ok);

test("4段そろえば正規化して返す", () => {
  const r = validateStageCapacity([...all()].reverse());
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.map((e) => e.stage), [...STAGE_NAMES]);
});

test("段の欠落・重複・未知を拒否する", () => {
  assert.match(validateStageCapacity(all().slice(1)).reason, /Discovery/);
  assert.match(validateStageCapacity([...all(), ok("Fetch")]).reason, /Fetch/);
  assert.match(validateStageCapacity([...all(), ok("Other")]).reason, /Other/);
  assert.equal(validateStageCapacity(null).ok, false);
});

test("範囲外・非整数を段名と項目つきで拒否する", () => {
  const bad = (k, v) => {
    const c = all();
    c[1] = { ...c[1], [k]: v };
    return validateStageCapacity(c);
  };
  assert.match(bad("capacity", 0).reason, /Fetch\.capacity/);
  assert.match(bad("capacity", 100001).reason, /Fetch\.capacity/);
  assert.match(bad("max_memory_bytes", 1024).reason, /Fetch\.max_memory_bytes/);
  assert.match(bad("max_memory_bytes", 17 * 1024 ** 3).reason, /Fetch\.max_memory_bytes/);
  assert.match(bad("wait_timeout_ms", 3600001).reason, /Fetch\.wait_timeout_ms/);
  assert.match(bad("wait_timeout_ms", 1.5).reason, /Fetch\.wait_timeout_ms/);
  assert.equal(bad("capacity", 100000).ok, true);
});
