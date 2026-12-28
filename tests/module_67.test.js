import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule67, executeSchedulerRule67 } from "../src/modules/module_67.js";

test("module 67 accepts valid input", () => {
  const r = new SchedulerRule67();
  const out = r.process({ value: 8 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 67 rejects negative input", () => {
  const r = new SchedulerRule67();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 67 computes batch stats", () => {
  const out = executeSchedulerRule67([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});