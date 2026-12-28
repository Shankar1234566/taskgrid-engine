import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule35, executeSchedulerRule35 } from "../src/modules/module_35.js";

test("module 35 accepts valid input", () => {
  const r = new SchedulerRule35();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 35 rejects negative input", () => {
  const r = new SchedulerRule35();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 35 computes batch stats", () => {
  const out = executeSchedulerRule35([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});