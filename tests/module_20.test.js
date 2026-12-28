import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule20, executeSchedulerRule20 } from "../src/modules/module_20.js";

test("module 20 accepts valid input", () => {
  const r = new SchedulerRule20();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 20 rejects negative input", () => {
  const r = new SchedulerRule20();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 20 computes batch stats", () => {
  const out = executeSchedulerRule20([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});