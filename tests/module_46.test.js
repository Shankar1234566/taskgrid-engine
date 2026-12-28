import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule46, executeSchedulerRule46 } from "../src/modules/module_46.js";

test("module 46 accepts valid input", () => {
  const r = new SchedulerRule46();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 46 rejects negative input", () => {
  const r = new SchedulerRule46();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 46 computes batch stats", () => {
  const out = executeSchedulerRule46([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});