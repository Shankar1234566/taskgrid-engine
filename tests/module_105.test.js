import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule105, executeSchedulerRule105 } from "../src/modules/module_105.js";

test("module 105 accepts valid input", () => {
  const r = new SchedulerRule105();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 105 rejects negative input", () => {
  const r = new SchedulerRule105();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 105 computes batch stats", () => {
  const out = executeSchedulerRule105([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});