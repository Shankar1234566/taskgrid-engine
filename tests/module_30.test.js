import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule30, executeSchedulerRule30 } from "../src/modules/module_30.js";

test("module 30 accepts valid input", () => {
  const r = new SchedulerRule30();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 30 rejects negative input", () => {
  const r = new SchedulerRule30();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 30 computes batch stats", () => {
  const out = executeSchedulerRule30([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});