import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule33, executeSchedulerRule33 } from "../src/modules/module_33.js";

test("module 33 accepts valid input", () => {
  const r = new SchedulerRule33();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 33 rejects negative input", () => {
  const r = new SchedulerRule33();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 33 computes batch stats", () => {
  const out = executeSchedulerRule33([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});