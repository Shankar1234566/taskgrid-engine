import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule17, executeSchedulerRule17 } from "../src/modules/module_17.js";

test("module 17 accepts valid input", () => {
  const r = new SchedulerRule17();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 17 rejects negative input", () => {
  const r = new SchedulerRule17();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 17 computes batch stats", () => {
  const out = executeSchedulerRule17([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});