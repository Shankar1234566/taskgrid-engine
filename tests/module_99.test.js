import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule99, executeSchedulerRule99 } from "../src/modules/module_99.js";

test("module 99 accepts valid input", () => {
  const r = new SchedulerRule99();
  const out = r.process({ value: 4 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 99 rejects negative input", () => {
  const r = new SchedulerRule99();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 99 computes batch stats", () => {
  const out = executeSchedulerRule99([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});