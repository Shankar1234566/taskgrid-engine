import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule14, executeSchedulerRule14 } from "../src/modules/module_14.js";

test("module 14 accepts valid input", () => {
  const r = new SchedulerRule14();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 14 rejects negative input", () => {
  const r = new SchedulerRule14();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 14 computes batch stats", () => {
  const out = executeSchedulerRule14([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});