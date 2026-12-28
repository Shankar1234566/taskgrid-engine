import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule102, executeSchedulerRule102 } from "../src/modules/module_102.js";

test("module 102 accepts valid input", () => {
  const r = new SchedulerRule102();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 102 rejects negative input", () => {
  const r = new SchedulerRule102();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 102 computes batch stats", () => {
  const out = executeSchedulerRule102([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});