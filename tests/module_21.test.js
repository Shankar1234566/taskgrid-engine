import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule21, executeSchedulerRule21 } from "../src/modules/module_21.js";

test("module 21 accepts valid input", () => {
  const r = new SchedulerRule21();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 21 rejects negative input", () => {
  const r = new SchedulerRule21();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 21 computes batch stats", () => {
  const out = executeSchedulerRule21([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});