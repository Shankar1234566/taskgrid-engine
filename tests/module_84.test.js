import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule84, executeSchedulerRule84 } from "../src/modules/module_84.js";

test("module 84 accepts valid input", () => {
  const r = new SchedulerRule84();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 84 rejects negative input", () => {
  const r = new SchedulerRule84();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 84 computes batch stats", () => {
  const out = executeSchedulerRule84([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});