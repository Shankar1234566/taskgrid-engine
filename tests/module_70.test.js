import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule70, executeSchedulerRule70 } from "../src/modules/module_70.js";

test("module 70 accepts valid input", () => {
  const r = new SchedulerRule70();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 70 rejects negative input", () => {
  const r = new SchedulerRule70();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 70 computes batch stats", () => {
  const out = executeSchedulerRule70([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});