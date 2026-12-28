import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule54, executeSchedulerRule54 } from "../src/modules/module_54.js";

test("module 54 accepts valid input", () => {
  const r = new SchedulerRule54();
  const out = r.process({ value: 4 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 54 rejects negative input", () => {
  const r = new SchedulerRule54();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 54 computes batch stats", () => {
  const out = executeSchedulerRule54([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});