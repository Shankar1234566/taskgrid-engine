import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule95, executeSchedulerRule95 } from "../src/modules/module_95.js";

test("module 95 accepts valid input", () => {
  const r = new SchedulerRule95();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 95 rejects negative input", () => {
  const r = new SchedulerRule95();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 95 computes batch stats", () => {
  const out = executeSchedulerRule95([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});