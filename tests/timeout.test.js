import test from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout, sleep, TaskTimeoutError } from '../src/index.js';

test('withTimeout resolves when the work finishes in time', async () => {
  const value = await withTimeout(async () => 'fast', {
    timeoutMs: 1000,
    taskId: 't',
  });
  assert.equal(value, 'fast');
});

test('withTimeout accepts synchronous work', async () => {
  const value = await withTimeout(() => 42, { timeoutMs: 1000, taskId: 't' });
  assert.equal(value, 42);
});

test('withTimeout rejects with TaskTimeoutError when work is too slow', async () => {
  await assert.rejects(
    () => withTimeout(() => new Promise((resolve) => setTimeout(resolve, 200)), {
      timeoutMs: 15,
      taskId: 'slow-task',
      attempt: 2,
    }),
    (error) => {
      assert.ok(error instanceof TaskTimeoutError);
      assert.equal(error.code, 'TASK_TIMEOUT');
      assert.equal(error.taskId, 'slow-task');
      assert.equal(error.timeoutMs, 15);
      assert.equal(error.attempt, 2);
      assert.match(error.message, /Task "slow-task" exceeded its timeout of 15ms/);
      return true;
    },
  );
});

test('withTimeout propagates handler errors unchanged', async () => {
  await assert.rejects(
    () => withTimeout(
      async () => {
        throw new RangeError('inner');
      },
      { timeoutMs: 1000, taskId: 't' },
    ),
    RangeError,
  );
});

test('withTimeout rejects when the signal aborts first', async () => {
  const controller = new AbortController();
  const promise = withTimeout(() => new Promise(() => {}), {
    timeoutMs: 5_000,
    taskId: 'hangs',
    signal: controller.signal,
  });
  setTimeout(() => controller.abort('stop'), 10);
  await assert.rejects(promise, /stop/);
});

test('withTimeout cleans up its abort listener (no leak)', async () => {
  const controller = new AbortController();
  const target = controller.signal;
  const before = typeof target.listenerCount === 'function'
    ? target.listenerCount('abort')
    : null;
  for (let index = 0; index < 20; index += 1) {
    await withTimeout(async () => 'ok', {
      timeoutMs: 1000,
      taskId: 't',
      signal: target,
    });
  }
  if (before !== null) {
    assert.equal(target.listenerCount('abort'), before, 'listeners are removed');
  }
  // And the signal still works afterwards.
  const pending = withTimeout(() => new Promise(() => {}), {
    timeoutMs: 5_000,
    taskId: 'x',
    signal: target,
  });
  controller.abort('final');
  await assert.rejects(pending, /final/);
});

test('sleep waits for the requested duration', async () => {
  const started = Date.now();
  await sleep(30);
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 25, `expected >=25ms, got ${elapsed}ms`);
});

test('sleep rejects when the signal aborts during the wait', async () => {
  const controller = new AbortController();
  const promise = sleep(5_000, controller.signal);
  setTimeout(() => controller.abort('interrupted'), 10);
  await assert.rejects(promise, /interrupted/);
});

test('sleep on an already-aborted signal rejects immediately', async () => {
  const controller = new AbortController();
  controller.abort('gone');
  await assert.rejects(sleep(1000, controller.signal), /gone/);
});

test('sleep without a signal behaves like a normal timer', async () => {
  await sleep(1);
});
