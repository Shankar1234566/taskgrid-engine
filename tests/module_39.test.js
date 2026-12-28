import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule39, executeSchedulerRule39 } from "../src/modules/module_39.js";

test("module 39 accepts valid input", () => {
  const r = new SchedulerRule39();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 39 rejects negative input", () => {
  const r = new SchedulerRule39();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 39 computes batch stats", () => {
  const out = executeSchedulerRule39([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});