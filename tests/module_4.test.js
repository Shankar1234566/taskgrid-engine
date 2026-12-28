import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule4, executeSchedulerRule4 } from "../src/modules/module_4.js";

test("module 4 accepts valid input", () => {
  const r = new SchedulerRule4();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 4 rejects negative input", () => {
  const r = new SchedulerRule4();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 4 computes batch stats", () => {
  const out = executeSchedulerRule4([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});