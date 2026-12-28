import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule34, executeSchedulerRule34 } from "../src/modules/module_34.js";

test("module 34 accepts valid input", () => {
  const r = new SchedulerRule34();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 34 rejects negative input", () => {
  const r = new SchedulerRule34();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 34 computes batch stats", () => {
  const out = executeSchedulerRule34([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});