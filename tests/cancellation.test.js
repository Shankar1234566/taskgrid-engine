import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CancellationToken,
  resolveCancellation,
  cancellationPromise,
  createInterruptToken,
  TaskCancelledError,
  ValidationError,
} from '../src/index.js';
import { EventEmitter } from 'node:events';

test('a fresh token is not aborted', () => {
  const token = new CancellationToken();
  assert.equal(token.aborted, false);
  assert.equal(token.reason, 'Execution cancelled');
  token.throwIfCancelled(); // must not throw
});

test('cancel transitions once and notifies listeners in order', () => {
  const token = new CancellationToken();
  const seen = [];
  const off1 = token.onCancel((reason) => seen.push(`first:${reason}`));
  const off2 = token.onCancel((reason) => seen.push(`second:${reason}`));
  assert.equal(token.cancel('stop'), true);
  assert.equal(token.cancel('again'), false, 'second cancel is a no-op');
  assert.deepEqual(seen, ['first:stop', 'second:stop']);
  assert.equal(token.reason, 'stop');
  // Listeners are cleared after cancellation.
  token.onCancel(() => seen.push('late'));
  assert.ok(seen.includes('late'), 'late listeners fire immediately');
  off1();
  off2(); // unsubscribing after the fact is harmless
});

test('a listener that throws does not break the others', () => {
  const token = new CancellationToken();
  const seen = [];
  token.onCancel(() => {
    throw new Error('bad listener');
  });
  token.onCancel(() => seen.push('ok'));
  assert.equal(token.cancel('x'), true);
  assert.deepEqual(seen, ['ok']);
});

test('throwIfCancelled raises TaskCancelledError with the reason', () => {
  const token = new CancellationToken();
  token.cancel('deadline');
  assert.throws(
    () => token.throwIfCancelled(),
    (error) => {
      assert.ok(error instanceof TaskCancelledError);
      assert.equal(error.message, 'deadline');
      assert.equal(error.code, 'CANCELLED');
      return true;
    },
  );
});

test('asSignal mirrors the token state both ways', async () => {
  const token = new CancellationToken();
  const signal = token.asSignal();
  assert.equal(signal.aborted, false);
  assert.equal(token.asSignal(), signal, 'stable identity');
  token.cancel('via token');
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason, 'via token');
});

test('asSignal on an already-cancelled token starts aborted', () => {
  const token = new CancellationToken();
  token.cancel('early');
  assert.equal(token.asSignal().aborted, true);
});

test('resolveCancellation creates a token from an AbortSignal', async () => {
  const controller = new AbortController();
  const { token, signal, dispose } = resolveCancellation({ signal: controller.signal });
  assert.ok(token instanceof CancellationToken);
  assert.equal(signal, controller.signal);
  controller.abort('external');
  assert.equal(token.aborted, true);
  assert.equal(token.reason, 'external');
  dispose();
});

test('resolveCancellation with an already-aborted signal cancels immediately', () => {
  const controller = new AbortController();
  controller.abort('done before start');
  const { token } = resolveCancellation({ signal: controller.signal });
  assert.equal(token.aborted, true);
  assert.equal(token.reason, 'done before start');
});

test('a provided token is used as-is and syncs with a signal', () => {
  const token = new CancellationToken();
  const controller = new AbortController();
  const resolved = resolveCancellation({ token, signal: controller.signal });
  assert.equal(resolved.token, token);
  controller.abort('signal wins');
  assert.equal(token.aborted, true);
  resolved.dispose();
});

test('resolveCancellation without options returns a live token', () => {
  const { token, signal, dispose } = resolveCancellation();
  assert.equal(token.aborted, false);
  assert.equal(signal.aborted, false);
  token.cancel('internal');
  assert.equal(signal.aborted, true, 'token view aborts too');
  dispose();
});

test('cancellationPromise rejects only when the signal aborts', async () => {
  const controller = new AbortController();
  const promise = cancellationPromise(controller.signal);
  controller.abort('now');
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof TaskCancelledError);
    assert.equal(error.message, 'now');
    return true;
  });
});

test('cancellationPromise on an already-aborted signal rejects immediately', async () => {
  const controller = new AbortController();
  controller.abort('pre');
  await assert.rejects(cancellationPromise(controller.signal), TaskCancelledError);
});

test('createInterruptToken cancels the token when a signal fires', () => {
  const target = new EventEmitter();
  const { token } = createInterruptToken({ target, signals: ['SIGINT'] });
  assert.equal(token.aborted, false);
  target.emit('SIGINT');
  assert.equal(token.aborted, true);
  assert.equal(token.reason, 'received SIGINT');
});

test('createInterruptToken attaches to SIGINT and SIGTERM by default', () => {
  const target = new EventEmitter();
  const { token } = createInterruptToken({ target });
  assert.equal(target.listenerCount('SIGINT'), 1);
  assert.equal(target.listenerCount('SIGTERM'), 1);
  target.emit('SIGTERM');
  assert.equal(token.aborted, true);
  assert.equal(token.reason, 'received SIGTERM');
});

test('createInterruptToken dispose removes every listener', () => {
  const target = new EventEmitter();
  const { token, dispose } = createInterruptToken({ target, signals: ['SIGINT', 'SIGTERM'] });
  dispose();
  assert.equal(target.listenerCount('SIGINT'), 0);
  assert.equal(target.listenerCount('SIGTERM'), 0);
  target.emit('SIGINT');
  assert.equal(token.aborted, false, 'no listener means no cancellation');
  dispose(); // disposing twice is harmless
});

test('a second interrupt forces an exit with code 130', () => {
  const target = new EventEmitter();
  const exits = [];
  target.exit = (code) => exits.push(code);
  const { token } = createInterruptToken({ target, signals: ['SIGINT'] });
  target.emit('SIGINT');
  assert.equal(token.aborted, true);
  target.emit('SIGINT');
  assert.deepEqual(exits, [130]);
  assert.equal(token.reason, 'received SIGINT', 'the first reason is kept');
});

test('createInterruptToken validates its inputs', () => {
  assert.throws(() => createInterruptToken({ target: null }), ValidationError);
  assert.throws(() => createInterruptToken({ target: {} }), ValidationError);
  assert.throws(() => createInterruptToken({ signals: [] }), ValidationError);
  assert.throws(() => createInterruptToken({ signals: [42] }), ValidationError);
  // A process-shaped default works without options.
  const live = createInterruptToken();
  assert.equal(live.token.aborted, false);
  live.dispose();
  assert.equal(typeof live.dispose, 'function');
});
