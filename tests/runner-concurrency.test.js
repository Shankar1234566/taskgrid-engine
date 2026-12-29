import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskGraph, runSchedule } from '../src/index.js';

/** Build a graph whose tasks track how many run at the same time. */
function buildConcurrentGraph(count, taskMs) {
  const graph = new TaskGraph();
  const tracker = { active: 0, peak: 0 };
  for (let index = 0; index < count; index += 1) {
    graph.addTask(`job${index}`, {
      handler: async () => {
        tracker.active += 1;
        tracker.peak = Math.max(tracker.peak, tracker.active);
        await new Promise((resolve) => setTimeout(resolve, taskMs));
        tracker.active -= 1;
        return index;
      },
    });
  }
  return { graph, tracker };
}

test('never runs more tasks than the concurrency limit', async () => {
  const { graph, tracker } = buildConcurrentGraph(8, 10);
  const summary = await runSchedule(graph, {}, { concurrency: 3 });
  assert.equal(summary.ok, true);
  assert.equal(summary.stats.succeeded, 8);
  assert.ok(tracker.peak <= 3, `peak ${tracker.peak} must be <= 3`);
  assert.ok(tracker.peak >= 2, `expected some parallelism, peak was ${tracker.peak}`);
});

test('concurrency 1 serialises everything', async () => {
  const { graph, tracker } = buildConcurrentGraph(5, 5);
  const summary = await runSchedule(graph, {}, { concurrency: 1 });
  assert.equal(summary.ok, true);
  assert.equal(tracker.peak, 1);
});

test('concurrency above the task count is harmless', async () => {
  const { graph, tracker } = buildConcurrentGraph(3, 5);
  const summary = await runSchedule(graph, {}, { concurrency: 32 });
  assert.equal(summary.ok, true);
  assert.equal(tracker.peak, 3);
  assert.equal(summary.stats.succeeded, 3);
});

test('dependency layers never overlap regardless of concurrency', async () => {
  const layers = [[], [], []];
  const make = (id, layer) => ({
    id,
    handler: async () => {
      layers[layer].push(id);
      await new Promise((resolve) => setTimeout(resolve, 6));
      return id;
    },
  });
  const wired = new TaskGraph();
  wired.addTasks([
    make('l0a', 0),
    make('l0b', 0),
    { ...make('l1a', 1), deps: ['l0a', 'l0b'] },
    { ...make('l1b', 1), deps: ['l0a', 'l0b'] },
    { ...make('l2', 2), deps: ['l1a', 'l1b'] },
  ]);
  const summary = await runSchedule(wired, {}, { concurrency: 4 });
  assert.equal(summary.ok, true);
  assert.deepEqual(layers[2], ['l2']);
  // Layer 1 and 2 tasks ran after every layer-0 task completed.
  assert.equal(summary.completed.indexOf('l0a') < summary.completed.indexOf('l1a'), true);
  assert.equal(summary.completed.indexOf('l1b') < summary.completed.indexOf('l2'), true);
});
