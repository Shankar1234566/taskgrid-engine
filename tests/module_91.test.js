import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule91, executeSchedulerRule91 } from "../src/modules/module_91.js";

test("module 91 accepts valid input", () => {
  const r = new SchedulerRule91();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 91 rejects negative input", () => {
  const r = new SchedulerRule91();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 91 computes batch stats", () => {
  const out = executeSchedulerRule91([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});