import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule96, executeSchedulerRule96 } from "../src/modules/module_96.js";

test("module 96 accepts valid input", () => {
  const r = new SchedulerRule96();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 96 rejects negative input", () => {
  const r = new SchedulerRule96();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 96 computes batch stats", () => {
  const out = executeSchedulerRule96([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});