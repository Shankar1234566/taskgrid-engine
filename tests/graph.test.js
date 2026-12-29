import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaskGraph,
  DuplicateTaskError,
  SelfDependencyError,
  DependentsExistError,
  ValidationError,
} from '../src/index.js';

test('addTask accepts a dependency array', () => {
  const graph = new TaskGraph();
  graph.addTask('build');
  graph.addTask('test', ['build']);
  assert.equal(graph.size, 2);
  assert.deepEqual(graph.dependenciesOf('test'), ['build']);
  assert.deepEqual(graph.dependentsOf('build'), ['test']);
});

test('addTask accepts a full definition object', () => {
  const graph = new TaskGraph();
  const handler = async () => 1;
  graph.addTask('job', { deps: ['prep'], handler, meta: { owner: 'ci' }, priority: 5 });
  const task = graph.getTask('job');
  assert.equal(task.handler, handler);
  assert.deepEqual([...task.dependencies], ['prep']);
  assert.equal(task.meta.owner, 'ci');
  assert.equal(task.priority, 5);
  assert.equal(Object.isFrozen(task), true);
});

test('addTask treats null/undefined definitions as "no dependencies"', () => {
  const graph = new TaskGraph();
  graph.addTask('solo', null);
  graph.addTask('other', undefined);
  assert.deepEqual(graph.dependenciesOf('solo'), []);
  assert.deepEqual(graph.dependenciesOf('other'), []);
  // Non-object, non-array definitions are still rejected.
  assert.throws(() => graph.addTask('bad', 'not-a-dep-list'), ValidationError);
});

test('duplicate ids are rejected with the existing dependencies', () => {
  const graph = new TaskGraph();
  graph.addTask('a', ['b']);
  assert.throws(
    () => graph.addTask('a'),
    (error) => {
      assert.ok(error instanceof DuplicateTaskError);
      assert.equal(error.code, 'DUPLICATE_TASK');
      assert.equal(error.taskId, 'a');
      assert.deepEqual(error.existingDependencies, ['b']);
      assert.match(error.message, /already exists/);
      return true;
    },
  );
});

test('self dependency is rejected at add time', () => {
  const graph = new TaskGraph();
  assert.throws(() => graph.addTask('loop', ['loop']), SelfDependencyError);
  assert.throws(() => graph.addTask('loop', { deps: ['loop'] }), SelfDependencyError);
  assert.equal(graph.size, 0);
});

test('duplicate dependencies inside one task are rejected', () => {
  const graph = new TaskGraph();
  graph.addTask('a');
  assert.throws(() => graph.addTask('b', ['a', 'a']), ValidationError);
});

test('invalid task definitions are rejected', () => {
  const graph = new TaskGraph();
  assert.throws(() => graph.addTask(''), ValidationError);
  assert.throws(() => graph.addTask(null), ValidationError);
  assert.throws(() => graph.addTask(42), ValidationError);
  assert.throws(() => graph.addTask('ok', 'not-an-array'), ValidationError);
  assert.throws(() => graph.addTask('ok', { handler: 'not-a-function' }), ValidationError);
  assert.equal(graph.size, 0);
});

test('addTasks is atomic: a bad definition rolls back the whole batch', () => {
  const graph = new TaskGraph();
  graph.addTask('existing');
  assert.throws(
    () => graph.addTasks([{ id: 'fresh' }, { id: 'bad', deps: ['bad'] }]),
    SelfDependencyError,
  );
  assert.equal(graph.hasTask('fresh'), false);
  assert.equal(graph.size, 1);
});

test('addTasks rejects duplicates inside the batch and against the graph', () => {
  const graph = new TaskGraph();
  graph.addTask('taken');
  assert.throws(() => graph.addTasks([{ id: 'x' }, { id: 'x' }]), DuplicateTaskError);
  assert.throws(() => graph.addTasks([{ id: 'taken' }]), DuplicateTaskError);
  assert.equal(graph.size, 1);
});

test('addTasks accepts an object map of definitions', () => {
  const graph = new TaskGraph();
  graph.addTasks({
    a: [],
    b: ['a'],
    c: { deps: ['a', 'b'], meta: { kind: 'final' } },
  });
  assert.equal(graph.size, 3);
  assert.deepEqual(graph.dependenciesOf('c'), ['a', 'b']);
  assert.equal(graph.getTask('c').meta.kind, 'final');
});

test('removeTask refuses while dependents still exist', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  assert.throws(
    () => graph.removeTask('a'),
    (error) => {
      assert.ok(error instanceof DependentsExistError);
      assert.deepEqual(error.dependents, ['b']);
      return true;
    },
  );
  assert.equal(graph.size, 2);
});

test('removeTask cascade removes dependents transitively', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
    { id: 'keep' },
  ]);
  const removed = graph.removeTask('a', { cascade: true });
  assert.deepEqual(removed.sort(), ['a', 'b', 'c']);
  assert.equal(graph.size, 1);
  assert.equal(graph.hasTask('keep'), true);
  // Reverse index for the removed nodes is gone too.
  assert.equal(graph.dependentsOf('keep').length, 0);
});

test('removeTask on a missing id throws a typed error', () => {
  const graph = new TaskGraph();
  assert.throws(() => graph.removeTask('ghost'), ValidationError);
});

test('taskIds preserves insertion order', () => {
  const graph = new TaskGraph();
  graph.addTasks(['z', 'a', 'm'].map((id) => ({ id })));
  assert.deepEqual(graph.taskIds(), ['z', 'a', 'm']);
});

test('clone produces an independent graph with the same shape', () => {
  const graph = new TaskGraph();
  const handler = async () => 'x';
  graph.addTasks([
    { id: 'a', handler },
    { id: 'b', deps: ['a'], meta: { n: 1 } },
  ]);
  const copy = graph.clone();
  assert.equal(copy.size, 2);
  assert.equal(copy.getTask('a').handler, handler);
  copy.removeTask('b');
  assert.equal(graph.hasTask('b'), true);
  copy.getTask('a'); // original untouched
});

test('toJSON exposes nodes and dependency edges', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  const json = graph.toJSON();
  assert.equal(json.nodes.length, 2);
  assert.deepEqual(json.edges, [['a', 'b']]);
  assert.equal(JSON.stringify(json).length > 0, true);
});

test('fromJSON round-trips toJSON output', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'build' },
    { id: 'lint' },
    { id: 'test', deps: ['build'] },
    { id: 'pack', deps: ['test', 'lint'] },
  ]);
  const copy = TaskGraph.fromJSON(graph.toJSON());
  assert.deepEqual(copy.taskIds(), graph.taskIds());
  assert.deepEqual(copy.executionOrder(), graph.executionOrder());
  for (const id of graph.taskIds()) {
    assert.deepEqual([...copy.getTask(id).dependencies], [...graph.getTask(id).dependencies]);
  }
});

test('fromJSON accepts a plain array of task definitions', () => {
  const graph = TaskGraph.fromJSON([{ id: 'a' }, { id: 'b', deps: ['a'] }]);
  assert.equal(graph.size, 2);
  assert.deepEqual(graph.executionOrder(), ['a', 'b']);
});

test('fromJSON derives dependencies from edges when nodes omit them', () => {
  const graph = TaskGraph.fromJSON({
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [
      ['a', 'b'],
      ['b', 'c'],
    ],
  });
  assert.deepEqual([...graph.getTask('b').dependencies], ['a']);
  assert.deepEqual([...graph.getTask('c').dependencies], ['b']);
  assert.deepEqual([...graph.getTask('a').dependencies], []);
  // An explicit deps key wins over the edges-derived one.
  const explicit = TaskGraph.fromJSON({
    nodes: [{ id: 'a' }, { id: 'b', deps: [] }],
    edges: [['a', 'b']],
  });
  assert.deepEqual([...explicit.getTask('b').dependencies], []);
});

test('fromJSON keeps descriptor extras (handler, priority, timeoutMs, retries, meta)', () => {
  const handler = async () => 'ok';
  const graph = TaskGraph.fromJSON({
    nodes: [
      { id: 'a', handler, priority: 7, timeoutMs: 500, retries: 2, meta: { team: 'core' } },
      { id: 'b', deps: ['a'] },
    ],
  });
  const task = graph.getTask('a');
  assert.equal(task.handler, handler);
  assert.equal(task.priority, 7);
  assert.equal(task.timeoutMs, 500);
  assert.equal(task.retries.maxAttempts, 3); // numeric shorthand -> retries after first
  assert.deepEqual(task.meta, { team: 'core' });
});

test('fromJSON rejects malformed payloads', () => {
  assert.throws(() => TaskGraph.fromJSON(null), (e) => {
    assert.ok(e instanceof ValidationError);
    assert.match(e.message, /fromJSON expects/);
    return true;
  });
  assert.throws(() => TaskGraph.fromJSON({ nodes: 'nope' }), ValidationError);
  assert.throws(() => TaskGraph.fromJSON({ nodes: [{ id: 42 }] }), /nodes\[0\] must be an object/);
  assert.throws(
    () => TaskGraph.fromJSON({ nodes: [{ id: 'a' }], edges: 'nope' }),
    /"edges" must be an array/,
  );
  assert.throws(
    () => TaskGraph.fromJSON({ nodes: [{ id: 'a' }], edges: [['a']] }),
    /edges\[0\] must be a \[from, to\] pair/,
  );
  // Payloads that reference unknown tasks are rejected up front.
  assert.throws(() => TaskGraph.fromJSON({ nodes: [{ id: 'b', deps: ['ghost'] }] }), ValidationError);
});

test('dependents declared before their dependency are preserved', () => {
  // Regression: adding a node used to wipe reverse edges that early
  // declarations had already recorded for it.
  const graph = new TaskGraph();
  graph.addTask('child', ['parent']);
  graph.addTask('parent');
  assert.deepEqual(graph.dependentsOf('parent'), ['child']);
  assert.deepEqual(graph.dependentsOf('child'), []);

  const batch = new TaskGraph();
  batch.addTasks([
    { id: 'late', deps: ['early'] },
    { id: 'early' },
  ]);
  assert.deepEqual(batch.dependentsOf('early'), ['late']);
});

test('dependents are available for cascade removal even when declared early', () => {
  const graph = new TaskGraph();
  graph.addTask('child', ['parent']);
  graph.addTask('parent');
  assert.throws(() => graph.removeTask('parent'), DependentsExistError);
  const removed = graph.removeTask('parent', { cascade: true });
  assert.deepEqual(removed, ['parent', 'child']);
  assert.equal(graph.size, 0);
});

test('subgraphs groups weakly connected components', () => {
  const graph = new TaskGraph();
  // Cluster 1: a -> b -> c.  Cluster 2: x -> y.  Isolated: solo.
  graph.addTasks([
    { id: 'a' },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
    { id: 'x' },
    { id: 'y', deps: ['x'] },
    { id: 'solo' },
  ]);
  const components = graph.subgraphs();
  assert.deepEqual(components, [['a', 'b', 'c'], ['x', 'y'], ['solo']]);
});

test('subgraphs ignores edge direction', () => {
  // A diamond plus a component that only links "backwards" through a
  // dependency declared before its target existed.
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'top' },
    { id: 'left', deps: ['top'] },
    { id: 'right', deps: ['top'] },
    { id: 'bottom', deps: ['left', 'right'] },
    { id: 'lonely' },
    { id: 'early', deps: ['late'] },
    { id: 'late' },
  ]);
  const components = graph.subgraphs();
  assert.deepEqual(components, [
    ['top', 'left', 'right', 'bottom'],
    ['lonely'],
    ['early', 'late'],
  ]);
});

test('subgraphs is deterministic and handles the empty graph', () => {
  assert.deepEqual(new TaskGraph().subgraphs(), []);
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'p' }, { id: 'q', deps: ['p'] }, { id: 'r' }]);
  assert.deepEqual(graph.subgraphs(), graph.subgraphs());
  assert.deepEqual(graph.subgraphs(), [['p', 'q'], ['r']]);
});

test('subgraphs on a cyclic component still terminates', () => {
  const graph = new TaskGraph();
  graph.addTask('a', ['b']);
  graph.addTask('b', ['a']);
  graph.addTask('c');
  assert.deepEqual(graph.subgraphs(), [['a', 'b'], ['c']]);
});
