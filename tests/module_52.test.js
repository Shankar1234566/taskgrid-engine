import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule52, executeSchedulerRule52 } from "../src/modules/module_52.js";

test("module 52 accepts valid input", () => {
  const r = new SchedulerRule52();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 52 rejects negative input", () => {
  const r = new SchedulerRule52();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 52 computes batch stats", () => {
  const out = executeSchedulerRule52([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});