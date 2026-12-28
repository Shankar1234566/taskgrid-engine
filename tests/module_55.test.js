import test from "node:test";
import assert from "node:assert/strict";
import { SchedulerRule55, executeSchedulerRule55 } from "../src/modules/module_55.js";

test("module 55 accepts valid input", () => {
  const r = new SchedulerRule55();
  const out = r.process({ value: 5 });
  assert.equal(out.valid, true);
  assert.equal(out.status, "ok");
});

test("module 55 rejects negative input", () => {
  const r = new SchedulerRule55();
  const out = r.process({ value: -2 });
  assert.equal(out.valid, false);
  assert.equal(out.status, "invalid");
});

test("module 55 computes batch stats", () => {
  const out = executeSchedulerRule55([{ value: 5 }, { value: -1 }, { value: 12 }]);
  assert.equal(out.stats.total, 3);
  assert.equal(out.stats.passed, 2);
});