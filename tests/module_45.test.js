import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule45, executeSchedulerRule45 } from "../src/modules/module_45.js";

test("module 45 accepts valid input", () => {
  const r = new SchedulerRule45();
  const out = r.process({ value: 4 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 45 rejects negative input", () => {
  const r = new SchedulerRule45();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 45 computes batch stats", () => {
  const out = executeSchedulerRule45([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});