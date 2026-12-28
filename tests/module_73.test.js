import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule73, executeSchedulerRule73 } from "../src/modules/module_73.js";

test("module 73 accepts valid input", () => {
  const r = new SchedulerRule73();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 73 rejects negative input", () => {
  const r = new SchedulerRule73();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 73 computes batch stats", () => {
  const out = executeSchedulerRule73([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});