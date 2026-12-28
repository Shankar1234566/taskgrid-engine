import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule19, executeSchedulerRule19 } from "../src/modules/module_19.js";

test("module 19 accepts valid input", () => {
  const r = new SchedulerRule19();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 19 rejects negative input", () => {
  const r = new SchedulerRule19();
  const out = r.process({ value: -6 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 19 computes batch stats", () => {
  const out = executeSchedulerRule19([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});