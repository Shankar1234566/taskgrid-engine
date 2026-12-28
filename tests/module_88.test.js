import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule88, executeSchedulerRule88 } from "../src/modules/module_88.js";

test("module 88 accepts valid input", () => {
  const r = new SchedulerRule88();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 88 rejects negative input", () => {
  const r = new SchedulerRule88();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 88 computes batch stats", () => {
  const out = executeSchedulerRule88([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});