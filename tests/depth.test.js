import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, ValidationError } from '../src/index.js';

test('depthOf counts edges on the longest dependency chain', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
    { id: 'd', deps: ['b'] },
  ]);
  assert.equal(graph.depthOf('a'), 0);
  assert.equal(graph.depthOf('b'), 1);
  assert.equal(graph.depthOf('c'), 2);
  assert.equal(graph.depthOf('d'), 2);
});

test('depthOf takes the maximum path through a diamond', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'root' },
    { id: 'short', deps: ['root'] },
    { id: 'long1', deps: ['root'] },
    { id: 'long2', deps: ['long1'] },
    { id: 'sink', deps: ['short', 'long2'] },
  ]);
  assert.equal(graph.depthOf('sink'), 3);
  assert.equal(graph.depthOf('short'), 1);
});

test('depthOf throws for an unknown task', () => {
  const graph = new TaskGraph();
  graph.addTask('known');
  assert.throws(() => graph.depthOf('unknown'), ValidationError);
});

test('depthOf handles a 2000-level chain without recursion limits', () => {
  const graph = new TaskGraph();
  graph.addTask('base');
  for (let index = 1; index < 2000; index += 1) {
    const dep = index === 1 ? 'base' : `level${index - 1}`;
    graph.addTask(`level${index}`, [dep]);
  }
  assert.equal(graph.depthOf('level1999'), 1999);
  assert.equal(graph.depthOf('base'), 0);
});

test('depthOf reports missing dependencies instead of crashing', () => {
  const graph = new TaskGraph();
  graph.addTask('broken', ['ghost']);
  assert.throws(
    () => graph.depthOf('broken'),
    (error) => {
      assert.equal(error.code, 'MISSING_DEPENDENCY');
      assert.equal(error.dependency, 'ghost');
      return true;
    },
  );
});

test('inspect summarises structure, waves and depth', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['a'] },
    { id: 'd', deps: ['b', 'c'] },
  ]);
  const info = graph.inspect();
  assert.equal(info.nodeCount, 4);
  assert.equal(info.edgeCount, 4);
  assert.equal(info.maxDepth, 2);
  assert.equal(info.waves.length, 3);
  const entry = info.nodes.find((node) => node.id === 'd');
  assert.deepEqual(entry.dependencies, ['b', 'c']);
  assert.deepEqual(entry.dependents, []);
  const root = info.nodes.find((node) => node.id === 'a');
  assert.deepEqual(root.dependents, ['b', 'c']);
});

test('inspect on an empty graph is well-formed', () => {
  const info = new TaskGraph().inspect();
  assert.equal(info.nodeCount, 0);
  assert.equal(info.edgeCount, 0);
  assert.equal(info.maxDepth, 0);
  assert.deepEqual(info.waves, []);
});

test('clone preserves depths', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
  ]);
  assert.equal(graph.clone().depthOf('c'), 2);
});
