import test from 'node:test';
import assert from 'node:assert/strict';

import { TaskGraph, createPlan, formatPlan, CycleError, ValidationError } from '../src/index.js';

function diamond() {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'root' },
    { id: 'short', deps: ['root'] },
    { id: 'long1', deps: ['root'] },
    { id: 'long2', deps: ['long1'] },
    { id: 'sink', deps: ['short', 'long2'] },
  ]);
  return graph;
}

test('createPlan reports order, waves, roots, leaves and counts', () => {
  const plan = createPlan(diamond());
  assert.deepEqual(plan.order, ['root', 'short', 'long1', 'long2', 'sink']);
  assert.deepEqual(plan.waves, [['root'], ['short', 'long1'], ['long2'], ['sink']]);
  assert.deepEqual(plan.roots, ['root']);
  assert.deepEqual(plan.leaves, ['sink']);
  assert.deepEqual(plan.counts, { tasks: 5, edges: 5, waves: 4, roots: 1, leaves: 1 });
  assert.equal(plan.maxDepth, 3);
  assert.deepEqual(plan.depth, {
    root: 0,
    short: 1,
    long1: 1,
    long2: 2,
    sink: 3,
  });
});

test('the critical path follows the longest chain', () => {
  const plan = createPlan(diamond());
  assert.deepEqual(plan.criticalPath, ['root', 'long1', 'long2', 'sink']);
});

test('the critical path breaks ties deterministically', () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a' },
    { id: 'b' },
    { id: 'c', deps: ['a', 'b'] },
  ]);
  const plan = createPlan(graph);
  // Both a and b give depth 1; the first in execution order wins.
  assert.deepEqual(plan.criticalPath, ['a', 'c']);
  assert.deepEqual(createPlan(graph).criticalPath, plan.criticalPath);
});

test('an empty graph produces an empty plan', () => {
  const plan = createPlan(new TaskGraph());
  assert.deepEqual(plan.order, []);
  assert.deepEqual(plan.waves, []);
  assert.deepEqual(plan.criticalPath, []);
  assert.equal(plan.maxDepth, 0);
  assert.deepEqual(plan.counts, { tasks: 0, edges: 0, waves: 0, roots: 0, leaves: 0 });
});

test('a wide graph reports one flat wave', () => {
  const graph = new TaskGraph();
  for (let index = 0; index < 10; index += 1) graph.addTask(`w${index}`);
  const plan = createPlan(graph);
  assert.equal(plan.counts.waves, 1);
  assert.equal(plan.counts.roots, 10);
  assert.equal(plan.counts.leaves, 10);
  assert.equal(plan.maxDepth, 0);
});

test('createPlan rejects non-graphs and surfaces structural errors', () => {
  assert.throws(() => createPlan(null), ValidationError);
  assert.throws(() => createPlan({}), ValidationError);
  assert.throws(() => createPlan('graph'), ValidationError);

  const cyclic = new TaskGraph();
  cyclic.addTask('a', ['b']);
  cyclic.addTask('b', ['a']);
  assert.throws(() => createPlan(cyclic), CycleError);

  const missing = new TaskGraph();
  missing.addTask('a', ['ghost']);
  assert.throws(() => createPlan(missing), (error) => {
    assert.equal(error.code, 'MISSING_DEPENDENCY');
    return true;
  });
});

test('formatPlan renders the headline, critical path and waves', () => {
  const text = formatPlan(createPlan(diamond()));
  assert.match(text, /Schedule plan: 5 tasks, 5 dependencies, 4 waves, max depth 3/);
  assert.match(text, /critical path \(4\): root > long1 > long2 > sink/);
  assert.match(text, /roots: root \| leaves: sink/);
  assert.match(text, /wave 0 \(1 task\)\n {2}root/);
  assert.match(text, /wave 2 \(1 task\)\n {2}long2/);
  assert.ok(text.endsWith('\n'));
});

test('formatPlan renders an empty graph with a short line', () => {
  const text = formatPlan(createPlan(new TaskGraph()));
  assert.equal(text, 'Schedule plan: empty graph, nothing to run\n');
});

test('formatPlan respects list separator and indent options', () => {
  const graph = new TaskGraph();
  graph.addTasks([{ id: 'a' }, { id: 'b' }, { id: 'c', deps: ['a', 'b'] }]);
  const text = formatPlan(createPlan(graph), { indent: '    ', listSeparator: ' / ' });
  assert.match(text, /wave 0 \(2 tasks\)\n {4}a\n {4}b/);
  assert.match(text, /roots: a \/ b/);
});

test('formatPlan rejects anything that is not a plan', () => {
  assert.throws(() => formatPlan(null), TypeError);
  assert.throws(() => formatPlan({}), TypeError);
  assert.throws(() => formatPlan({ order: [], waves: 'nope' }), TypeError);
});

test('plans are stable across repeated calls on the same graph', () => {
  const graph = diamond();
  assert.deepEqual(createPlan(graph), createPlan(graph));
});
