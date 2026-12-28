import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule12, executeSchedulerRule12 } from "../src/modules/module_12.js";

test("module 12 accepts valid input", () => {
  const r = new SchedulerRule12();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 12 rejects negative input", () => {
  const r = new SchedulerRule12();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 12 computes batch stats", () => {
  const out = executeSchedulerRule12([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});