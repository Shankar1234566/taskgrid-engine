/**
 * Task model and lifecycle states.
 *
 * A task is a small immutable descriptor plus mutable run state.  The graph
 * only ever reads the descriptor fields; the runner is the only writer of the
 * run-state fields, which keeps the two concerns separated.
 */

import { assertDependencies, assertHandler, assertTaskId } from './validation.js';
import { ValidationError } from './errors.js';
import { createRetryPolicy } from './retry.js';

/**
 * Lifecycle states a task can occupy during a run.
 *
 * ```
 * pending ─▶ ready ─▶ running ─▶ succeeded
 *    │          │        │  ├──▶ failed
 *    │          │        │  └──▶ retrying ─▶ running
 *    │          │        └─────▶ cancelled
 *    ├──────────┴──────────────▶ skipped   (upstream failure / missing handler)
 *    └─────────────────────────▶ cancelled (run cancelled before start)
 * ```
 */
export const TaskState = Object.freeze({
  PENDING: 'pending',
  READY: 'ready',
  RUNNING: 'running',
  RETRYING: 'retrying',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  SKIPPED: 'skipped',
  CANCELLED: 'cancelled',
});

/** States that will never change again once a run finishes. */
export const TERMINAL_STATES = Object.freeze([
  TaskState.SUCCEEDED,
  TaskState.FAILED,
  TaskState.SKIPPED,
  TaskState.CANCELLED,
]);

/**
 * @typedef {object} TaskDescriptor
 * @property {string} id
 * @property {string[]} dependencies
 * @property {Function|null} handler
 * @property {object} meta Arbitrary user metadata.
 * @property {number|null} timeoutMs Per-task timeout override.
 * @property {object|null} retries Per-task retry policy override.
 * @property {number} priority Higher runs first among ready tasks.
 * @property {number} createdAt Epoch ms when the task was added.
 */

/**
 * Create a validated task descriptor.
 *
 * @param {object} definition `{ id, deps|dependencies, handler, meta, timeoutMs, retries, priority }`
 * @param {object} [context] `{ now }` clock used for `createdAt`.
 * @returns {TaskDescriptor}
 * @throws {import('./errors.js').ValidationError} When any field is invalid.
 */
export function createTask(definition, context = {}) {
  if (definition === null || typeof definition !== 'object' || Array.isArray(definition)) {
    throw new ValidationError('Task definition must be an object', { path: 'task' });
  }
  const { id, deps, dependencies, handler, meta, timeoutMs, retries, priority } = definition;
  const taskId = assertTaskId(id);
  const depList = assertDependencies(deps ?? dependencies, taskId);
  const resolvedHandler = assertHandler(handler, taskId);
  /** @type {object|null} Normalised retry policy. */
  let resolvedRetries = null;

  if (timeoutMs !== undefined && timeoutMs !== null) {
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new ValidationError(`timeoutMs for "${taskId}" must be a positive integer`, {
        path: 'timeoutMs',
        taskId,
      });
    }
  }
  if (retries !== undefined && retries !== null) {
    // Normalising here means an invalid policy fails at graph-build time
    // rather than halfway through a run.
    resolvedRetries = createRetryPolicy(retries);
  }
  if (priority !== undefined && priority !== null && !Number.isInteger(priority)) {
    throw new ValidationError(`priority for "${taskId}" must be an integer`, {
      path: 'priority',
      taskId,
    });
  }
  if (meta !== undefined && meta !== null && (typeof meta !== 'object' || Array.isArray(meta))) {
    throw new ValidationError(`meta for "${taskId}" must be an object`, { path: 'meta', taskId });
  }

  const now = typeof context.now === 'function' ? context.now() : Date.now();
  return Object.freeze({
    id: taskId,
    dependencies: Object.freeze(depList),
    handler: resolvedHandler,
    meta: Object.freeze({ ...(meta ?? {}) }),
    timeoutMs: timeoutMs ?? null,
    retries: resolvedRetries,
    priority: priority ?? 0,
    createdAt: now,
  });
}

/**
 * Mutable per-run state for one task.
 */
export class TaskRunState {
  /** @param {string} taskId */
  constructor(taskId) {
    this.taskId = taskId;
    this.state = TaskState.PENDING;
    this.attempts = 0;
    this.startedAt = null;
    this.endedAt = null;
    this.durationMs = null;
    this.result = undefined;
    this.error = null;
    this.skipReason = null;
    this.history = [];
  }

  /**
   * Record a state transition with a timestamp.
   *
   * @param {string} next Next state (must be a known state).
   * @param {object} [detail] Extra fields stored on the history entry.
   * @param {number} [now] Epoch ms.
   * @returns {object} The history entry.
   */
  transition(next, detail = {}, now = Date.now()) {
    if (!Object.values(TaskState).includes(next)) {
      throw new ValidationError(`Unknown task state "${next}"`, { path: 'state', taskId: this.taskId });
    }
    const entry = { from: this.state, to: next, at: now, ...detail };
    this.state = next;
    this.history.push(entry);
    return entry;
  }

  /** @returns {object} Snapshot safe to hand to reports or JSON. */
  toJSON() {
    return {
      taskId: this.taskId,
      state: this.state,
      attempts: this.attempts,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      durationMs: this.durationMs,
      skipReason: this.skipReason,
      error: this.error ? { message: this.error.message, code: this.error.code ?? null } : null,
      history: this.history,
    };
  }
}

/**
 * Resolve the concrete retry policy for a task.
 *
 * @param {TaskDescriptor} task
 * @param {object|null} defaultPolicy
 * @returns {object|null}
 */
export function resolveRetries(task, defaultPolicy) {
  if (task.retries && typeof task.retries === 'object') return task.retries;
  if (defaultPolicy && typeof defaultPolicy === 'object') return defaultPolicy;
  return null;
}

/**
 * Resolve the timeout for a task.
 *
 * @param {TaskDescriptor} task
 * @param {number|undefined} defaultTimeoutMs
 * @returns {number|null}
 */
export function resolveTimeout(task, defaultTimeoutMs) {
  if (Number.isInteger(task.timeoutMs) && task.timeoutMs > 0) return task.timeoutMs;
  if (Number.isInteger(defaultTimeoutMs) && defaultTimeoutMs > 0) return defaultTimeoutMs;
  return null;
}

