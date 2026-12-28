import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule41, executeSchedulerRule41 } from "../src/modules/module_41.js";

test("module 41 accepts valid input", () => {
  const r = new SchedulerRule41();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 41 rejects negative input", () => {
  const r = new SchedulerRule41();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 41 computes batch stats", () => {
  const out = executeSchedulerRule41([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});