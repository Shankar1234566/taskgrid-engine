import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule74, executeSchedulerRule74 } from "../src/modules/module_74.js";

test("module 74 accepts valid input", () => {
  const r = new SchedulerRule74();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 74 rejects negative input", () => {
  const r = new SchedulerRule74();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 74 computes batch stats", () => {
  const out = executeSchedulerRule74([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});