import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule75, executeSchedulerRule75 } from "../src/modules/module_75.js";

test("module 75 accepts valid input", () => {
  const r = new SchedulerRule75();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 75 rejects negative input", () => {
  const r = new SchedulerRule75();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 75 computes batch stats", () => {
  const out = executeSchedulerRule75([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});