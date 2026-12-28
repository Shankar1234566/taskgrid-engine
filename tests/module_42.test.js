import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule42, executeSchedulerRule42 } from "../src/modules/module_42.js";

test("module 42 accepts valid input", () => {
  const r = new SchedulerRule42();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 42 rejects negative input", () => {
  const r = new SchedulerRule42();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 42 computes batch stats", () => {
  const out = executeSchedulerRule42([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});