import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule97, executeSchedulerRule97 } from "../src/modules/module_97.js";

test("module 97 accepts valid input", () => {
  const r = new SchedulerRule97();
  const out = r.process({ value: 11 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 97 rejects negative input", () => {
  const r = new SchedulerRule97();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 97 computes batch stats", () => {
  const out = executeSchedulerRule97([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});