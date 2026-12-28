import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule101, executeSchedulerRule101 } from "../src/modules/module_101.js";

test("module 101 accepts valid input", () => {
  const r = new SchedulerRule101();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 101 rejects negative input", () => {
  const r = new SchedulerRule101();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 101 computes batch stats", () => {
  const out = executeSchedulerRule101([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});