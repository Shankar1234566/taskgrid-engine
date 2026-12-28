import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule48, executeSchedulerRule48 } from "../src/modules/module_48.js";

test("module 48 accepts valid input", () => {
  const r = new SchedulerRule48();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 48 rejects negative input", () => {
  const r = new SchedulerRule48();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 48 computes batch stats", () => {
  const out = executeSchedulerRule48([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});