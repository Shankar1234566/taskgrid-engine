import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule13, executeSchedulerRule13 } from "../src/modules/module_13.js";

test("module 13 accepts valid input", () => {
  const r = new SchedulerRule13();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 13 rejects negative input", () => {
  const r = new SchedulerRule13();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 13 computes batch stats", () => {
  const out = executeSchedulerRule13([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});