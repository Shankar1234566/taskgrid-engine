import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule82, executeSchedulerRule82 } from "../src/modules/module_82.js";

test("module 82 accepts valid input", () => {
  const r = new SchedulerRule82();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 82 rejects negative input", () => {
  const r = new SchedulerRule82();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 82 computes batch stats", () => {
  const out = executeSchedulerRule82([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});