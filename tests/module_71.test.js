import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule71, executeSchedulerRule71 } from "../src/modules/module_71.js";

test("module 71 accepts valid input", () => {
  const r = new SchedulerRule71();
  const out = r.process({ value: 12 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 71 rejects negative input", () => {
  const r = new SchedulerRule71();
  const out = r.process({ value: -3 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 71 computes batch stats", () => {
  const out = executeSchedulerRule71([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});