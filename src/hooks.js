/**
 * Execution hooks.
 *
 * Hooks let callers observe a run (metrics, tracing, logging) without
 * modifying the engine.  Hook failures are isolated: a broken hook is
 * reported to the logger and never aborts the run, because observability code
 * must not be able to take production down.
 *
 * Supported hooks:
 *   - `onRunStart({ graph, order, options })`
 *   - `onRunEnd(summary)`
 *   - `onTaskStart({ taskId, attempt, dependencies })`
 *   - `onTaskEnd({ taskId, state, durationMs, attempts, error })`
 *   - `onTaskRetry({ taskId, attempt, delayMs, error })`
 *   - `onTaskSkip({ taskId, reason })`
 *   - `onTaskCancel({ taskId, reason })`
 */

import { ValidationError, HookError } from './errors.js';

/** Every hook name the engine may call, in notification order. */
export const HOOK_NAMES = Object.freeze([
  'onRunStart',
  'onRunEnd',
  'onTaskStart',
  'onTaskRetry',
  'onTaskEnd',
  'onTaskSkip',
  'onTaskCancel',
]);

/**
 * @typedef {object} HookSet
 * @property {(payload: object) => void} [onRunStart]
 * @property {(payload: object) => void} [onRunEnd]
 * @property {(payload: object) => void} [onTaskStart]
 * @property {(payload: object) => void} [onTaskRetry]
 * @property {(payload: object) => void} [onTaskEnd]
 * @property {(payload: object) => void} [onTaskSkip]
 * @property {(payload: object) => void} [onTaskCancel]
 */

/**
 * Validate and wrap a hook set.
 *
 * @param {HookSet} [hooks]
 * @param {{logger?: {warn: Function}}} [logger] Where hook failures are reported.
 * @returns {{emit: (name: string, payload: object) => void, hooks: HookSet, failures: object[]}}
 * @throws {import('./errors.js').ValidationError} When a hook is not a function.
 */
export function createHookRegistry(hooks = {}, logger = null) {
  if (hooks === null || typeof hooks !== 'object' || Array.isArray(hooks)) {
    throw new ValidationError('hooks must be an object', { path: 'hooks' });
  }
  for (const key of Object.keys(hooks)) {
    if (!HOOK_NAMES.includes(key)) {
      throw new ValidationError(
        `Unknown hook "${key}". Supported hooks: ${HOOK_NAMES.join(', ')}`,
        { path: 'hooks' },
      );
    }
    if (typeof hooks[key] !== 'function') {
      throw new ValidationError(`Hook "${key}" must be a function`, { path: `hooks.${key}` });
    }
  }

  const failures = [];

  return {
    hooks,
    failures,
    emit(name, payload) {
      const fn = hooks[name];
      if (typeof fn !== 'function') return;
      try {
        fn(payload);
      } catch (cause) {
        const error = new HookError(name, cause);
        failures.push(error.toJSON());
        if (logger && typeof logger.warn === 'function') {
          logger.warn(`hook ${name} failed`, { hook: name, error: error.message });
        }
      }
    },
  };
}

/**
 * Count how many hook callbacks are defined.
 *
 * @param {HookSet} hooks
 * @returns {number}
 */
export function activeHookCount(hooks) {
  if (!hooks) return 0;
  return HOOK_NAMES.filter((name) => typeof hooks[name] === 'function').length;
}
