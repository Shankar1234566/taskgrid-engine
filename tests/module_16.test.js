import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule16, executeSchedulerRule16 } from "../src/modules/module_16.js";

test("module 16 accepts valid input", () => {
  const r = new SchedulerRule16();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 16 rejects negative input", () => {
  const r = new SchedulerRule16();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 16 computes batch stats", () => {
  const out = executeSchedulerRule16([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});