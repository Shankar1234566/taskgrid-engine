import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule87, executeSchedulerRule87 } from "../src/modules/module_87.js";

test("module 87 accepts valid input", () => {
  const r = new SchedulerRule87();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 87 rejects negative input", () => {
  const r = new SchedulerRule87();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 87 computes batch stats", () => {
  const out = executeSchedulerRule87([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});