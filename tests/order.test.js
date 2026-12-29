import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph } from '../src/index.js';

/** Assert that `order` is a valid topological order for `graph`. */
function assertValidOrder(graph, order) {
  const seen = new Set();
  for (const id of order) {
    for (const dep of graph.dependenciesOf(id)) {
      assert.ok(seen.has(dep), `dependency ${dep} must run before ${id}`);
    }
    seen.add(id);
  }
  assert.equal(order.length, graph.size, 'every task appears exactly once');
  assert.equal(new Set(order).size, order.length, 'no duplicates');
}

test('execution order puts dependencies first', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'deploy', deps: ['test', 'build'] },
    { id: 'test', deps: ['build'] },
    { id: 'build' },
  ]);
  const order = graph.executionOrder();
  assertValidOrder(graph, order);
  assert.equal(order[0], 'build');
  assert.equal(order[order.length - 1], 'deploy');
});

test('execution order is deterministic across calls', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b' },
    { id: 'c', deps: ['a', 'b'] },
    { id: 'd', deps: ['b'] },
    { id: 'e', deps: ['c', 'd'] },
  ]);
  const first = graph.executionOrder();
  const second = graph.executionOrder();
  assert.deepEqual(first, second);
});

test('independent tasks keep their insertion order', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'four' }]);
  assert.deepEqual(graph.executionOrder(), ['one', 'two', 'three', 'four']);
});

test('waves groups tasks by dependency level', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b' },
    { id: 'c', deps: ['a'] },
    { id: 'd', deps: ['b', 'c'] },
  ]);
  const waves = graph.waves();
  assert.deepEqual(waves[0], ['a', 'b']);
  assert.deepEqual(waves[1], ['c']);
  assert.deepEqual(waves[2], ['d']);
});

test('validate returns ok for a healthy graph', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  assert.deepEqual(graph.validate(), { ok: true });
});

test('a diamond produces a valid topological order', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'top' },
    { id: 'left', deps: ['top'] },
    { id: 'right', deps: ['top'] },
    { id: 'bottom', deps: ['left', 'right'] },
  ]);
  const order = graph.executionOrder();
  assertValidOrder(graph, order);
  assert.equal(order[0], 'top');
  assert.equal(order[order.length - 1], 'bottom');
});

test('deep chain of 5000 tasks orders without overflowing the stack', () => {
  const graph = new TaskGraph();
  const count = 5000;
  graph.addTask('t0');
  for (let index = 1; index < count; index += 1) {
    graph.addTask(`t${index}`, [`t${index - 1}`]);
  }
  const order = graph.executionOrder();
  assert.equal(order.length, count);
  assert.equal(order[0], 't0');
  assert.equal(order[count - 1], `t${count - 1}`);
  assert.equal(graph.depthOf(`t${count - 1}`), count - 1);
});

test('waves on a wide graph stay flat', () => {
  const graph = new TaskGraph();
  for (let index = 0; index < 50; index += 1) graph.addTask(`w${index}`);
  const waves = graph.waves();
  assert.equal(waves.length, 1);
  assert.equal(waves[0].length, 50);
});
