import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule25, executeSchedulerRule25 } from "../src/modules/module_25.js";

test("module 25 accepts valid input", () => {
  const r = new SchedulerRule25();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 25 rejects negative input", () => {
  const r = new SchedulerRule25();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 25 computes batch stats", () => {
  const out = executeSchedulerRule25([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});