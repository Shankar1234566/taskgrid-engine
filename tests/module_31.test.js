import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule31, executeSchedulerRule31 } from "../src/modules/module_31.js";

test("module 31 accepts valid input", () => {
  const r = new SchedulerRule31();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 31 rejects negative input", () => {
  const r = new SchedulerRule31();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 31 computes batch stats", () => {
  const out = executeSchedulerRule31([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});