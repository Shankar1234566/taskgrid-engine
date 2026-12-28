import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule50, executeSchedulerRule50 } from "../src/modules/module_50.js";

test("module 50 accepts valid input", () => {
  const r = new SchedulerRule50();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 50 rejects negative input", () => {
  const r = new SchedulerRule50();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 50 computes batch stats", () => {
  const out = executeSchedulerRule50([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});