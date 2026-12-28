import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule23, executeSchedulerRule23 } from "../src/modules/module_23.js";

test("module 23 accepts valid input", () => {
  const r = new SchedulerRule23();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 23 rejects negative input", () => {
  const r = new SchedulerRule23();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 23 computes batch stats", () => {
  const out = executeSchedulerRule23([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});