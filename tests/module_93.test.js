import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule93, executeSchedulerRule93 } from "../src/modules/module_93.js";

test("module 93 accepts valid input", () => {
  const r = new SchedulerRule93();
  const out = r.process({ value: 7 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 93 rejects negative input", () => {
  const r = new SchedulerRule93();
  const out = r.process({ value: -5 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 93 computes batch stats", () => {
  const out = executeSchedulerRule93([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});