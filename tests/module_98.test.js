import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule98, executeSchedulerRule98 } from "../src/modules/module_98.js";

test("module 98 accepts valid input", () => {
  const r = new SchedulerRule98();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 98 rejects negative input", () => {
  const r = new SchedulerRule98();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 98 computes batch stats", () => {
  const out = executeSchedulerRule98([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});