import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule61, executeSchedulerRule61 } from "../src/modules/module_61.js";

test("module 61 accepts valid input", () => {
  const r = new SchedulerRule61();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 61 rejects negative input", () => {
  const r = new SchedulerRule61();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 61 computes batch stats", () => {
  const out = executeSchedulerRule61([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});