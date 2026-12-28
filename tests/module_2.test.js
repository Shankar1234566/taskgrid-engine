import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule2, executeSchedulerRule2 } from "../src/modules/module_2.js";

test("module 2 accepts valid input", () => {
  const r = new SchedulerRule2();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 2 rejects negative input", () => {
  const r = new SchedulerRule2();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 2 computes batch stats", () => {
  const out = executeSchedulerRule2([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});