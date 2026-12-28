import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule38, executeSchedulerRule38 } from "../src/modules/module_38.js";

test("module 38 accepts valid input", () => {
  const r = new SchedulerRule38();
  const out = r.process({ value: 6 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 38 rejects negative input", () => {
  const r = new SchedulerRule38();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 38 computes batch stats", () => {
  const out = executeSchedulerRule38([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});