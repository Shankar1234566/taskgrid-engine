import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule32, executeSchedulerRule32 } from "../src/modules/module_32.js";

test("module 32 accepts valid input", () => {
  const r = new SchedulerRule32();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 32 rejects negative input", () => {
  const r = new SchedulerRule32();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 32 computes batch stats", () => {
  const out = executeSchedulerRule32([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});