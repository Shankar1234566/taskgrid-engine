import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule26, executeSchedulerRule26 } from "../src/modules/module_26.js";

test("module 26 accepts valid input", () => {
  const r = new SchedulerRule26();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 26 rejects negative input", () => {
  const r = new SchedulerRule26();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 26 computes batch stats", () => {
  const out = executeSchedulerRule26([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});