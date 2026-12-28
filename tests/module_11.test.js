import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule11, executeSchedulerRule11 } from "../src/modules/module_11.js";

test("module 11 accepts valid input", () => {
  const r = new SchedulerRule11();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 11 rejects negative input", () => {
  const r = new SchedulerRule11();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 11 computes batch stats", () => {
  const out = executeSchedulerRule11([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});