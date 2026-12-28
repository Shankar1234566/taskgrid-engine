import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph } from '../src/graph.js';
import { runSchedule } from '../src/runner.js';

test('resolves order', () => {
  const g = new TaskGraph();
  g.addTask('build'); g.addTask('test', ['build']); g.addTask('deploy', ['test']);
  assert.deepEqual(g.executionOrder(), ['build', 'test', 'deploy']);
});
test('detects cycles', () => {
  const g = new TaskGraph();
  g.addTask('a', ['b']); g.addTask('b', ['a']);
  assert.throws(() => g.executionOrder(), /Cycle detected/);
});
test('runs handlers', async () => {
  const g = new TaskGraph();
  g.addTask('a'); g.addTask('b', ['a']);
  const out = await runSchedule(g, { a: () => 2, b: (r) => r.a * 3 });
  assert.equal(out.results.b, 6);
});
