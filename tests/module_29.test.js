import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule29, executeSchedulerRule29 } from "../src/modules/module_29.js";

test("module 29 accepts valid input", () => {
  const r = new SchedulerRule29();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 29 rejects negative input", () => {
  const r = new SchedulerRule29();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 29 computes batch stats", () => {
  const out = executeSchedulerRule29([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});