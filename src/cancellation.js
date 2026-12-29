/**
 * Cancellation primitives.
 *
 * The runner accepts either a native `AbortSignal` or a {@link CancellationToken}
 * created by this module.  Tokens support cooperative cancellation: handlers
 * receive the token (as an `AbortSignal`) and are expected to stop early when
 * it fires; tasks that have not started yet never start.
 */

import { TaskCancelledError, ValidationError } from './errors.js';

export class CancellationToken {
  /**
   * @param {{reason?: string}} [options]
   */
  constructor(options = {}) {
    this._aborted = false;
    this._reason = options.reason ?? 'Execution cancelled';
    this._listeners = new Set();
    /** @type {AbortController|null} Lazily created controller for AbortSignal interop. */
    this._controller = null;
  }

  /** @returns {boolean} */
  get aborted() {
    return this._aborted;
  }

  /** @returns {string} Reason reported to listeners. */
  get reason() {
    return this._reason;
  }

  /**
   * Abort the token.
   *
   * @param {string} [reason]
   * @returns {boolean} True when this call performed the transition.
   */
  cancel(reason) {
    if (this._aborted) return false;
    this._aborted = true;
    this._reason = reason ?? this._reason;
    for (const listener of [...this._listeners]) {
      try {
        listener(this._reason);
      } catch {
        // Listener failures must not prevent the remaining listeners from
        // observing the cancellation.
      }
    }
    this._listeners.clear();
    this._controller?.abort(this._reason);
    return true;
  }

  /**
   * Register a callback invoked once when the token is cancelled (immediately
   * if it already is).
   *
   * @param {(reason: string) => void} listener
   * @returns {() => void} Unsubscribe function.
   */
  onCancel(listener) {
    if (this._aborted) {
      try {
        listener(this._reason);
      } catch {
        /* ignore */
      }
      return () => {};
    }
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * @param {string} [message]
   * @throws {TaskCancelledError} When the token is aborted.
   */
  throwIfCancelled(message) {
    if (this._aborted) throw new TaskCancelledError(message ?? this._reason);
  }

  /**
   * An `AbortSignal` view of this token (stable identity after first use).
   *
   * @returns {AbortSignal}
   */
  asSignal() {
    if (!this._controller) {
      this._controller = new AbortController();
      if (this._aborted) this._controller.abort(this._reason);
      else this.onCancel((reason) => this._controller.abort(reason));
    }
    return this._controller.signal;
  }
}

/**
 * Normalise the different ways a caller can express cancellation.
 *
 * @param {{signal?: AbortSignal, token?: CancellationToken}} [options]
 * @returns {{token: CancellationToken, signal: AbortSignal, dispose: () => void}}
 */
export function resolveCancellation(options = {}) {
  if (options.token instanceof CancellationToken) {
    const token = options.token;
    if (options.signal) {
      // Keep the provided token in sync with the provided signal so handlers
      // and callers observe one source of truth.
      if (options.signal.aborted) {
        token.cancel(String(options.signal.reason ?? 'Aborted'));
      } else {
        const onAbort = () => token.cancel(String(options.signal.reason ?? 'Aborted'));
        options.signal.addEventListener('abort', onAbort, { once: true });
        return {
          token,
          signal: options.signal,
          dispose: () => options.signal.removeEventListener('abort', onAbort),
        };
      }
    }
    return { token, signal: options.signal ?? token.asSignal(), dispose: () => {} };
  }

  const token = new CancellationToken();
  const signal = options.signal ?? token.asSignal();
  let unsubscribe = () => {};
  if (options.signal) {
    if (options.signal.aborted) token.cancel(String(options.signal.reason ?? 'Aborted'));
    else {
      const onAbort = () => token.cancel(String(signal.reason ?? 'Aborted'));
      options.signal.addEventListener('abort', onAbort, { once: true });
      unsubscribe = () => options.signal.removeEventListener('abort', onAbort);
    }
  }
  return { token, signal, dispose: unsubscribe };
}

/**
 * Reject with {@link TaskCancelledError} as soon as `signal` aborts.
 *
 * @param {AbortSignal} signal
 * @returns {Promise<never>} A promise that only settles on cancellation.
 */
export function cancellationPromise(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(new TaskCancelledError(String(signal.reason ?? 'Execution cancelled')));
      return;
    }
    signal.addEventListener(
      'abort',
      () => reject(new TaskCancelledError(String(signal.reason ?? 'Execution cancelled'))),
      { once: true },
    );
  });
}

/**
 * Wire OS interrupt signals to a {@link CancellationToken} so Ctrl-C cancels a
 * run gracefully (running handlers observe the abort, pending tasks are marked
 * cancelled, a partial report is still produced) instead of killing the
 * process mid-task.
 *
 * ```js
 * const { token, dispose } = createInterruptToken();
 * try {
 *   await runSchedule(graph, {}, { token });
 * } finally {
 *   dispose(); // always remove the listeners
 * }
 * ```
 *
 * @param {{signals?: string[], target?: {on: Function, removeListener: Function}}} [options]
 *   `target` defaults to the global `process`; pass any EventEmitter-shaped
 *   object to test without touching real signals.
 * @returns {{token: CancellationToken, dispose: () => void}}
 * @throws {ValidationError} When `target` cannot register listeners.
 */
export function createInterruptToken(options = {}) {
  const signals = options.signals ?? ['SIGINT', 'SIGTERM'];
  // `??` would swallow an explicit null, which is a caller mistake worth reporting.
  const target = options.target === undefined ? process : options.target;
  if (
    !target ||
    typeof target.on !== 'function' ||
    typeof target.removeListener !== 'function'
  ) {
    throw new ValidationError('createInterruptToken target must provide on() and removeListener()', {
      path: 'target',
    });
  }
  if (!Array.isArray(signals) || signals.length === 0 || signals.some((s) => typeof s !== 'string')) {
    throw new ValidationError('signals must be a non-empty array of strings', { path: 'signals' });
  }

  const token = new CancellationToken();
  const attached = [];
  for (const signal of signals) {
    const listener = () => {
      if (token.aborted && typeof target.exit === 'function') {
        // Second interrupt: the caller asked to stop, stop hard (128 + SIGINT).
        target.exit(130);
        return;
      }
      token.cancel(`received ${signal}`);
    };
    target.on(signal, listener);
    attached.push([signal, listener]);
  }
  return {
    token,
    dispose: () => {
      for (const [signal, listener] of attached) target.removeListener(signal, listener);
      attached.length = 0;
    },
  };
}
