import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule85, executeSchedulerRule85 } from "../src/modules/module_85.js";

test("module 85 accepts valid input", () => {
  const r = new SchedulerRule85();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 85 rejects negative input", () => {
  const r = new SchedulerRule85();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 85 computes batch stats", () => {
  const out = executeSchedulerRule85([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});