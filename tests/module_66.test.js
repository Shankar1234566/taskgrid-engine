import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule66, executeSchedulerRule66 } from "../src/modules/module_66.js";

test("module 66 accepts valid input", () => {
  const r = new SchedulerRule66();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 66 rejects negative input", () => {
  const r = new SchedulerRule66();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 66 computes batch stats", () => {
  const out = executeSchedulerRule66([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});