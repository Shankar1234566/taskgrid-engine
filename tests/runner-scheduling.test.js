import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule } from '../src/index.js';

test('concurrency 1 runs tasks strictly one at a time', async () => {
  const graph = new TaskGraph();
  let active = 0;
  let peak = 0;
  const make = (id) => ({
    id,
    handler: async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 8));
      active -= 1;
      return id;
    },
  });
  graph.addTasks([make('one'), make('two'), make('three'), make('four')]);
  const summary = await runSchedule(graph, {}, { concurrency: 1 });
  assert.equal(summary.ok, true);
  assert.equal(peak, 1);
  // Insertion order is preserved when everything is ready up front.
  assert.deepEqual(summary.completed, ['one', 'two', 'three', 'four']);
});

test('higher priority tasks start first among ready tasks', async () => {
  const graph = new TaskGraph();
  const started = [];
  const track = (id) => ({
    id,
    handler: async () => {
      started.push(id);
      await new Promise((resolve) => setTimeout(resolve, 5));
    },
  });
  graph.addTask('low', { ...track('low'), priority: 0 });
  graph.addTask('high', { ...track('high'), priority: 10 });
  graph.addTask('medium', { ...track('medium'), priority: 5 });
  const summary = await runSchedule(graph, {}, { concurrency: 1 });
  assert.equal(summary.ok, true);
  assert.deepEqual(started, ['high', 'medium', 'low']);
});

test('dependencies still win over priority', async () => {
  const graph = new TaskGraph();
  const started = [];
  const track = (id) => ({
    id,
    handler: async () => {
      started.push(id);
      await new Promise((resolve) => setTimeout(resolve, 3));
    },
  });
  // `gate` must run first despite lower priority.
  graph.addTask('gate', { ...track('gate'), priority: -5 });
  graph.addTask('eager', { ...track('eager'), priority: 100, deps: ['gate'] });
  const summary = await runSchedule(graph, {}, { concurrency: 1 });
  assert.deepEqual(started, ['gate', 'eager']);
  assert.equal(summary.ok, true);
});

test('summaries are reproducible for the same graph', async () => {
  const build = () => {
    const graph = new TaskGraph();
    graph.addTasks([
      { id: 'a', handler: async () => 1 },
      { id: 'b', handler: async () => 2 },
      { id: 'c', deps: ['a', 'b'], handler: async ({ results }) => results.a + results.b },
      { id: 'd', deps: ['c'], handler: async ({ results }) => results.c * 10 },
    ]);
    return graph;
  };
  const first = await runSchedule(build(), {}, { concurrency: 3 });
  const second = await runSchedule(build(), {}, { concurrency: 3 });
  assert.deepEqual(first.order, second.order);
  assert.deepEqual(first.completed, second.completed);
  assert.deepEqual(first.states, second.states);
  assert.deepEqual(first.results, second.results);
});

test('a wide graph finishes with modest concurrency', async () => {
  const graph = new TaskGraph();
  for (let index = 0; index < 40; index += 1) {
    graph.addTask(`w${index}`, { handler: async () => index });
  }
  const summary = await runSchedule(graph, {}, { concurrency: 4 });
  assert.equal(summary.ok, true);
  assert.equal(summary.stats.succeeded, 40);
  assert.deepEqual(Object.keys(summary.results).sort(), summary.order.slice().sort());
});
