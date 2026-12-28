import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule49, executeSchedulerRule49 } from "../src/modules/module_49.js";

test("module 49 accepts valid input", () => {
  const r = new SchedulerRule49();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 49 rejects negative input", () => {
  const r = new SchedulerRule49();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 49 computes batch stats", () => {
  const out = executeSchedulerRule49([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});