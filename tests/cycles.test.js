import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, CycleError, SelfDependencyError, runSchedule } from '../src/index.js';

test('a two-node cycle is detected with a concrete path', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'p', deps: ['q'] },
    { id: 'q', deps: ['p'] },
  ]);
  assert.throws(
    () => graph.executionOrder(),
    (error) => {
      assert.ok(error instanceof CycleError);
      assert.equal(error.code, 'CYCLE');
      assert.ok(Array.isArray(error.cycle));
      assert.ok(error.cycle.length >= 3, 'path should repeat the start node');
      assert.equal(error.cycle[0], error.cycle[error.cycle.length - 1]);
      assert.match(error.message, /Circular dependency detected/);
      return true;
    },
  );
});

test('a three-node cycle reports a path through all participants', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', deps: ['c'] },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
  ]);
  try {
    graph.executionOrder();
    assert.fail('expected a CycleError');
  } catch (error) {
    assert.ok(error instanceof CycleError);
    const members = new Set(error.cycle);
    assert.deepEqual([...members].sort(), ['a', 'b', 'c']);
    assert.equal(error.cycle[0], error.cycle[error.cycle.length - 1]);
  }
});

test('self dependency is rejected before it can form a cycle', () => {
  const graph = new TaskGraph();
  assert.throws(() => graph.addTask('me', ['me']), SelfDependencyError);
});

test('validate reports cycles too', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'x', deps: ['y'] },
    { id: 'y', deps: ['x'] },
  ]);
  assert.throws(() => graph.validate(), CycleError);
});

test('wouldCreateCycle predicts prospective cycles', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', deps: ['b'] },
    { id: 'b', deps: ['c'] },
  ]);
  // c depending on a would close the loop a -> b -> c -> a.
  assert.equal(graph.wouldCreateCycle('c', ['a']), true);
  assert.equal(graph.wouldCreateCycle('c', ['b']), true);
  assert.equal(graph.wouldCreateCycle('c', []), false);
  assert.equal(graph.wouldCreateCycle('new', ['a']), false);
});

test('wouldCreateCycle ignores already-visited branches', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['a'] },
    { id: 'd', deps: ['b', 'c'] },
  ]);
  assert.equal(graph.wouldCreateCycle('a', ['d']), true);
  assert.equal(graph.wouldCreateCycle('d', ['a']), false);
});

test('depthOf on a cyclic graph throws instead of hanging', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', deps: ['b'] },
    { id: 'b', deps: ['a'] },
  ]);
  assert.throws(() => graph.depthOf('a'), CycleError);
  assert.throws(() => graph.inspect(), CycleError);
});

test('runSchedule surfaces the cycle error to the caller', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', deps: ['b'] },
    { id: 'b', deps: ['a'] },
  ]);
  await assert.rejects(() => runSchedule(graph), (error) => {
    assert.ok(error instanceof CycleError);
    return true;
  });
});

test('missing dependencies are reported before cycles', () => {
  const graph = new TaskGraph();
  graph.addTask('needs-ghost', ['ghost']);
  assert.throws(
    () => graph.executionOrder(),
    (error) => {
      assert.equal(error.code, 'MISSING_DEPENDENCY');
      assert.equal(error.dependency, 'ghost');
      return true;
    },
  );
});
