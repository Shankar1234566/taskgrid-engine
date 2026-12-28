import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule5, executeSchedulerRule5 } from "../src/modules/module_5.js";

test("module 5 accepts valid input", () => {
  const r = new SchedulerRule5();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 5 rejects negative input", () => {
  const r = new SchedulerRule5();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 5 computes batch stats", () => {
  const out = executeSchedulerRule5([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});