import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule, TaskState } from '../src/index.js';

test('skipped tasks record why they were skipped', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'fails', handler: async () => { throw new Error('nope'); } },
    { id: 'child', deps: ['fails'], handler: async () => 'never' },
  ]);
  const error = await runSchedule(graph).catch((e) => e);
  assert.equal(error.summary.states.child, TaskState.SKIPPED);
  assert.match(error.summary.reasons.child, /upstream task "fails" failed/);
  assert.equal(error.summary.attempts.child, 0);
  assert.equal(error.summary.durations.child, 0);
});

test('skip propagates through multiple levels', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'root-fail', handler: async () => { throw new Error('root'); } },
    { id: 'mid', deps: ['root-fail'], handler: async () => 'never' },
    { id: 'leaf', deps: ['mid'], handler: async () => 'never' },
  ]);
  const error = await runSchedule(graph).catch((e) => e);
  assert.equal(error.summary.states.mid, TaskState.SKIPPED);
  assert.equal(error.summary.states.leaf, TaskState.SKIPPED);
  assert.equal(error.summary.stats.skipped, 2);
  assert.deepEqual(error.summary.completed.slice().sort(), ['leaf', 'mid', 'root-fail']);
});

test('a task without a handler is skipped, not failed', async () => {
  const graph = new TaskGraph();
  graph.addTask('no-handler');
  const summary = await runSchedule(graph);
  assert.equal(summary.ok, true, 'a missing handler is not a run failure');
  assert.equal(summary.states['no-handler'], TaskState.SKIPPED);
  assert.match(summary.reasons['no-handler'], /no handler configured/);
});

test('dependents of a handler-less task are skipped too', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'no-handler' },
    { id: 'child', deps: ['no-handler'], handler: async () => 'never' },
    { id: 'independent', handler: async () => 'ran' },
  ]);
  const summary = await runSchedule(graph, {}, { concurrency: 1 });
  assert.equal(summary.states['no-handler'], TaskState.SKIPPED);
  assert.equal(summary.states.child, TaskState.SKIPPED);
  assert.equal(summary.states.independent, TaskState.SUCCEEDED);
  assert.equal(summary.ok, true);
});

test('skip reasons do not block unrelated branches', async () => {
  const graph = new TaskGraph();
  graph.addTasks([
    { id: 'a', handler: async () => { throw new Error('a failed'); } },
    { id: 'a-child', deps: ['a'], handler: async () => 'never' },
    { id: 'b', handler: async () => 'b ran' },
    { id: 'b-child', deps: ['b'], handler: async ({ results }) => `after ${results.b}` },
  ]);
  const summary = await runSchedule(graph, {}, {
    concurrency: 1,
    failFast: false,
    continueOnError: true,
  });
  assert.equal(summary.states.a, TaskState.FAILED);
  assert.equal(summary.states['a-child'], TaskState.SKIPPED);
  assert.equal(summary.states['b-child'], TaskState.SUCCEEDED);
  assert.equal(summary.results['b-child'], 'after b ran');
});

test('onTaskSkip hook fires for every skipped task', async () => {
  const graph = new TaskGraph();
  const skipped = [];
  graph.addTasks([
    { id: 'boom', handler: async () => { throw new Error('x'); } },
    { id: 's1', deps: ['boom'], handler: async () => 1 },
    { id: 's2', deps: ['s1'], handler: async () => 2 },
  ]);
  await runSchedule(graph, {}, {
    hooks: { onTaskSkip: (event) => skipped.push(event) },
  }).catch(() => {});
  assert.deepEqual(skipped.map((e) => e.taskId), ['s1', 's2']);
  assert.match(skipped[0].reason, /upstream task "boom" failed/);
});
