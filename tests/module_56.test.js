import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule56, executeSchedulerRule56 } from "../src/modules/module_56.js";

test("module 56 accepts valid input", () => {
  const r = new SchedulerRule56();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 56 rejects negative input", () => {
  const r = new SchedulerRule56();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 56 computes batch stats", () => {
  const out = executeSchedulerRule56([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});