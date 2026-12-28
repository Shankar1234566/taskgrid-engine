import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule65, executeSchedulerRule65 } from "../src/modules/module_65.js";

test("module 65 accepts valid input", () => {
  const r = new SchedulerRule65();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 65 rejects negative input", () => {
  const r = new SchedulerRule65();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 65 computes batch stats", () => {
  const out = executeSchedulerRule65([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});