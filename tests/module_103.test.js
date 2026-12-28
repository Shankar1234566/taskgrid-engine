import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule103, executeSchedulerRule103 } from "../src/modules/module_103.js";

test("module 103 accepts valid input", () => {
  const r = new SchedulerRule103();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 103 rejects negative input", () => {
  const r = new SchedulerRule103();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 103 computes batch stats", () => {
  const out = executeSchedulerRule103([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});