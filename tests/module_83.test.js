import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule83, executeSchedulerRule83 } from "../src/modules/module_83.js";

test("module 83 accepts valid input", () => {
  const r = new SchedulerRule83();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 83 rejects negative input", () => {
  const r = new SchedulerRule83();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 83 computes batch stats", () => {
  const out = executeSchedulerRule83([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});