/**
 * Timeout helper.
 *
 * `withTimeout` races a promise against a timer.  The timer is always cleared,
 * so a run of thousands of fast tasks does not leave thousands of live timers
 * behind (a real problem with a naive `setTimeout` + `Promise.race`).
 */

import { TaskTimeoutError } from './errors.js';

/**
 * @param {number} ms Timeout in milliseconds.
 * @param {string} taskId Task the timeout belongs to.
 * @param {number} [attempt]
 * @returns {{promise: Promise<never>, cancel: () => void}} The racing promise.
 */
function timeoutPromise(ms, taskId, attempt) {
  let handle = null;
  const promise = new Promise((_, reject) => {
    handle = setTimeout(() => {
      reject(new TaskTimeoutError(taskId, ms, attempt));
    }, ms);
    // Do not keep the process alive just for a timeout that may never fire.
    if (typeof handle.unref === 'function') handle.unref();
  });
  return { promise, cancel: () => clearTimeout(handle) };
}

/**
 * @param {AbortSignal} signal
 * @returns {{promise: Promise<never>, dispose: () => void}} Rejects as soon as
 *   the signal aborts; `dispose` removes the listener when the race settles.
 */
function signalRejection(signal) {
  let onAbort = null;
  const promise = new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    onAbort = () => reject(signal.reason ?? new Error('Aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  return {
    promise,
    dispose: () => {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Resolve with `work()` or reject with {@link TaskTimeoutError}.
 *
 * @template T
 * @param {() => Promise<T>|T} work Unit of work (invoked immediately).
 * @param {{timeoutMs: number, taskId: string, attempt?: number, signal?: AbortSignal}} options
 * @returns {Promise<T>}
 */
export async function withTimeout(work, options) {
  const { timeoutMs, taskId, attempt = 1, signal } = options;
  const timer = timeoutPromise(timeoutMs, taskId, attempt);
  const abort = signal ? signalRejection(signal) : null;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      timer.promise,
      ...(abort ? [abort.promise] : []),
    ]);
  } finally {
    timer.cancel();
    abort?.dispose();
  }
}

/**
 * Sleep that can be cancelled through an `AbortSignal`.
 *
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const handle = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(handle);
      reject(signal.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
