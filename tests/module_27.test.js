import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule27, executeSchedulerRule27 } from "../src/modules/module_27.js";

test("module 27 accepts valid input", () => {
  const r = new SchedulerRule27();
  const out = r.process({ value: 4 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 27 rejects negative input", () => {
  const r = new SchedulerRule27();
  const out = r.process({ value: -4 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 27 computes batch stats", () => {
  const out = executeSchedulerRule27([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});