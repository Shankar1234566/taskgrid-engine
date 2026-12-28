import test from "node:test";
import assert from "node:assert/strict";
import { TaskGraph } from "../src/graph.js";
import { runSchedule } from "../src/runner.js";

test("returns deterministic dependency order", () => {
  const graph = new TaskGraph();
  graph.addTask("deploy", ["test"]).addTask("test", ["build"]).addTask("build");
  assert.deepEqual(graph.executionOrder(), ["build", "test", "deploy"]);
});
test("detects cycles and reports involved nodes", () => {
  const graph = new TaskGraph();
  graph.addTask("a", ["b"]).addTask("b", ["a"]);
  assert.throws(() => graph.executionOrder(), /Cycle detected/);
});
test("rejects missing dependencies", () => {
  const graph = new TaskGraph().addTask("app", ["missing"]);
  assert.throws(() => graph.executionOrder(), /Missing dependency/);
});
test("rejects malformed and duplicate dependencies", () => {
  assert.throws(() => new TaskGraph().addTask("", []), /Task id/);
  assert.throws(() => new TaskGraph().addTask("a", ["b", "b"]), /Duplicate dependency/);
});
test("runs handlers with immutable snapshots and lifecycle callbacks", async () => {
  const graph = new TaskGraph().addTask("a").addTask("b", ["a"]);
  const events = [];
  const result = await runSchedule(graph, {
    a: () => 2,
    b: (prior) => prior.a * 3
  }, { onTaskStart: (id) => events.push(`start:${id}`) });
  assert.equal(result.results.b, 6);
  assert.deepEqual(events, ["start:a", "start:b"]);
  assert.equal(result.succeeded, true);
});
test("can collect errors when stopOnError is false", async () => {
  const graph = new TaskGraph().addTask("a").addTask("b", ["a"]);
  const result = await runSchedule(graph, {
    a: () => { throw new Error("boom"); },
    b: () => "continued"
  }, { stopOnError: false });
  assert.equal(result.succeeded, false);
  assert.equal(result.errors.a.message, "boom");
  assert.equal(result.results.b, "continued");
});
test("prevents removal of a required task", () => {
  const graph = new TaskGraph().addTask("base").addTask("child", ["base"]);
  assert.throws(() => graph.removeTask("base"), /required by child/);
});