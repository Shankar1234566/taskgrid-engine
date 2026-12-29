/**
 * Input validation shared by the graph, the runner and the public API.
 *
 * All validators are pure and throw typed errors from `errors.js`; nothing is
 * mutated before every field of a request has been validated, which is what
 * makes batch operations such as `addTasks` atomic.
 */

import { SelfDependencyError, ValidationError } from './errors.js';
import { createRetryPolicy } from './retry.js';
import { CancellationToken } from './cancellation.js';

/** Longest accepted task id. */
export const MAX_TASK_ID_LENGTH = 200;

/** Longest accepted dependency list for one task. */
export const MAX_DEPENDENCIES = 1_000;

/** Upper bound for `concurrency`; larger values rarely help and are likely typos. */
export const MAX_CONCURRENCY = 64;

/** C0 control characters and DEL are never valid inside an identifier. */
const CONTROL_CHARS = new RegExp('[\\u0000-\\u001F\\u007F]');

/**
 * Validate a task identifier.
 *
 * @param {unknown} id Candidate id.
 * @param {string} [path] Dotted path used in the error message.
 * @returns {string} The id (ids are exact; they are not trimmed).
 * @throws {ValidationError} When the id is not an acceptable identifier.
 */
export function assertTaskId(id, path = 'id') {
  if (typeof id !== 'string') {
    throw new ValidationError(`Task id must be a string, received ${describe(id)}`, { path });
  }
  if (id.length === 0) {
    throw new ValidationError('Task id must not be empty', { path, taskId: id });
  }
  if (id.length > MAX_TASK_ID_LENGTH) {
    throw new ValidationError(
      `Task id is ${id.length} characters; the maximum is ${MAX_TASK_ID_LENGTH}`,
      { path, taskId: id.slice(0, 40) },
    );
  }
  if (CONTROL_CHARS.test(id)) {
    throw new ValidationError('Task id must not contain control characters', { path });
  }
  return id;
}

/**
 * Validate a dependency list.
 *
 * @param {unknown} deps Candidate list.
 * @param {string} taskId Owning task (used for the self-dependency error).
 * @returns {string[]} A fresh array of validated ids.
 * @throws {ValidationError} On non-arrays, bad ids or self-dependencies.
 */
export function assertDependencies(deps, taskId) {
  if (deps === undefined || deps === null) return [];
  if (!Array.isArray(deps)) {
    throw new ValidationError(`Dependencies of "${taskId}" must be an array, received ${describe(deps)}`, {
      path: 'deps',
      taskId,
    });
  }
  if (deps.length > MAX_DEPENDENCIES) {
    throw new ValidationError(
      `Task "${taskId}" declares ${deps.length} dependencies; the maximum is ${MAX_DEPENDENCIES}`,
      { path: 'deps', taskId },
    );
  }
  const seen = new Set();
  for (const dep of deps) {
    assertTaskId(dep, 'deps[]');
    if (dep === taskId) throw new SelfDependencyError(taskId);
    if (seen.has(dep)) {
      throw new ValidationError(`Task "${taskId}" lists dependency "${dep}" twice`, {
        path: 'deps',
        taskId,
      });
    }
    seen.add(dep);
  }
  return [...deps];
}

/**
 * Validate an optional handler.
 *
 * @param {unknown} handler Candidate handler.
 * @param {string} taskId Owning task.
 * @returns {Function|null}
 * @throws {ValidationError} When the handler is neither nullish nor a function.
 */
export function assertHandler(handler, taskId) {
  if (handler === undefined || handler === null) return null;
  if (typeof handler !== 'function') {
    throw new ValidationError(
      `Handler for "${taskId}" must be a function, received ${describe(handler)}`,
      { path: 'handler', taskId },
    );
  }
  return handler;
}

/**
 * Validate a positive integer option.
 *
 * @param {unknown} value
 * @param {string} path
 * @param {{min?: number, max?: number, allowUndefined?: boolean}} [bounds]
 * @returns {number|undefined}
 * @throws {ValidationError}
 */
export function assertInteger(value, path, bounds = {}) {
  const { min = 0, max = Number.MAX_SAFE_INTEGER, allowUndefined = false } = bounds;
  if (value === undefined && allowUndefined) return undefined;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(
      `Option "${path}" must be an integer between ${min} and ${max}, received ${describe(value)}`,
      { path },
    );
  }
  return value;
}

/**
 * Validate a boolean option.
 *
 * @param {unknown} value
 * @param {string} path
 * @param {boolean} [allowUndefined]
 * @returns {boolean|undefined}
 * @throws {ValidationError}
 */
export function assertBoolean(value, path, allowUndefined = true) {
  if (value === undefined && allowUndefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new ValidationError(`Option "${path}" must be a boolean, received ${describe(value)}`, {
      path,
    });
  }
  return value;
}

/**
 * Validate an object option.
 *
 * @param {unknown} value
 * @param {string} path
 * @param {boolean} [allowUndefined]
 * @returns {object|undefined}
 * @throws {ValidationError}
 */
export function assertObject(value, path, allowUndefined = true) {
  if (value === undefined && allowUndefined) return undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`Option "${path}" must be an object, received ${describe(value)}`, {
      path,
    });
  }
  return value;
}

/** Option keys accepted by {@link normalizeRunOptions}. */
export const RUN_OPTION_KEYS = Object.freeze([
  'concurrency',
  'continueOnError',
  'requireHandlers',
  'failFast',
  'defaultTimeoutMs',
  'defaultRetries',
  'hooks',
  'logger',
  'signal',
  'token',
  'clock',
]);

/**
 * Validate the runner option bag in one place.
 *
 * @param {unknown} input Raw options.
 * @returns {object} A normalised copy with defaults applied.
 * @throws {ValidationError} On unknown keys or invalid values.
 */
export function normalizeRunOptions(input) {
  if (input === undefined || input === null) return normalizeRunOptions({});
  assertObject(input, 'options', false);

  const allowed = new Set(RUN_OPTION_KEYS);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new ValidationError(`Unknown option "${key}". Supported options: ${[...allowed].join(', ')}`, {
        path: key,
      });
    }
  }

  const options = { ...input };
  options.concurrency = assertInteger(options.concurrency ?? 1, 'concurrency', {
    min: 1,
    max: MAX_CONCURRENCY,
  });
  options.continueOnError = assertBoolean(options.continueOnError ?? false, 'continueOnError') ?? false;
  options.requireHandlers = assertBoolean(options.requireHandlers ?? false, 'requireHandlers') ?? false;
  options.failFast = assertBoolean(options.failFast ?? true, 'failFast') ?? true;
  options.defaultTimeoutMs = assertInteger(options.defaultTimeoutMs, 'defaultTimeoutMs', {
    min: 0,
    max: 86_400_000,
    allowUndefined: true,
  });
  if (options.defaultRetries !== undefined && options.defaultRetries !== null) {
    options.defaultRetries = createRetryPolicy(options.defaultRetries);
  }
  assertObject(options.hooks, 'hooks');
  assertObject(options.logger, 'logger');
  if (options.clock !== undefined && options.clock !== null) {
    const isFunction = typeof options.clock === 'function';
    const hasNow = typeof options.clock === 'object' && typeof options.clock.now === 'function';
    if (!isFunction && !hasNow) {
      throw new ValidationError('Option "clock" must be a function or an object with now()', {
        path: 'clock',
      });
    }
  }
  if (options.signal !== undefined && options.signal !== null) {
    const signal = options.signal;
    if (typeof signal !== 'object' || typeof signal.aborted !== 'boolean') {
      throw new ValidationError('Option "signal" must be an AbortSignal', { path: 'signal' });
    }
  }
  if (options.token !== undefined && options.token !== null && !(options.token instanceof CancellationToken)) {
    throw new ValidationError('Option "token" must be a CancellationToken', { path: 'token' });
  }
  return options;
}

/**
 * @param {unknown} value
 * @returns {string} Compact description used in validation messages.
 */
export function describe(value) {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'string') return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}...` : value);
  if (typeof value === 'object') return 'an object';
  return `${typeof value} (${String(value)})`;
}
