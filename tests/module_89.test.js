import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule89, executeSchedulerRule89 } from "../src/modules/module_89.js";

test("module 89 accepts valid input", () => {
  const r = new SchedulerRule89();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 89 rejects negative input", () => {
  const r = new SchedulerRule89();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 89 computes batch stats", () => {
  const out = executeSchedulerRule89([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});