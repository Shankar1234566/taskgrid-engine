import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule59, executeSchedulerRule59 } from "../src/modules/module_59.js";

test("module 59 accepts valid input", () => {
  const r = new SchedulerRule59();
  const out = r.process({ value: 9 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 59 rejects negative input", () => {
  const r = new SchedulerRule59();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 59 computes batch stats", () => {
  const out = executeSchedulerRule59([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});