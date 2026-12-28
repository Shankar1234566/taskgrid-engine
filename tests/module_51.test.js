import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule51, executeSchedulerRule51 } from "../src/modules/module_51.js";

test("module 51 accepts valid input", () => {
  const r = new SchedulerRule51();
  const out = r.process({ value: 10 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 51 rejects negative input", () => {
  const r = new SchedulerRule51();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 51 computes batch stats", () => {
  const out = executeSchedulerRule51([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});