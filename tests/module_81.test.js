import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule81, executeSchedulerRule81 } from "../src/modules/module_81.js";

test("module 81 accepts valid input", () => {
  const r = new SchedulerRule81();
  const out = r.process({ value: 4 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 81 rejects negative input", () => {
  const r = new SchedulerRule81();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 81 computes batch stats", () => {
  const out = executeSchedulerRule81([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});