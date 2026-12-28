import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule53, executeSchedulerRule53 } from "../src/modules/module_53.js";

test("module 53 accepts valid input", () => {
  const r = new SchedulerRule53();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 53 rejects negative input", () => {
  const r = new SchedulerRule53();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 53 computes batch stats", () => {
  const out = executeSchedulerRule53([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});