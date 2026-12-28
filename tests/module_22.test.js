import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule22, executeSchedulerRule22 } from "../src/modules/module_22.js";

test("module 22 accepts valid input", () => {
  const r = new SchedulerRule22();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 22 rejects negative input", () => {
  const r = new SchedulerRule22();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 22 computes batch stats", () => {
  const out = executeSchedulerRule22([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});