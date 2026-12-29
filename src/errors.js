/**
 * Structured error hierarchy for TaskGrid.
 *
 * Every error carries machine readable `code`, and failures that happen while
 * a task runs additionally carry the task id, the phase that failed and the
 * original cause, so callers never have to parse an error message to know
 * what went wrong.
 */

/** Base class for every error thrown by TaskGrid. */
export class TaskGridError extends Error {
  /**
   * @param {string} message
   * @param {{code?: string, taskId?: string|null, cause?: unknown, context?: object}} [options]
   */
  constructor(message, options = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code ?? 'TASKGRID_ERROR';
    this.taskId = options.taskId ?? null;
    this.context = options.context ?? {};
  }

  /** Structured form for logs and reports. */
  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      taskId: this.taskId,
      context: this.context,
    };
  }
}

/** Invalid caller input (ids, dependencies, handlers, options). */
export class ValidationError extends TaskGridError {
  /**
   * @param {string} message
   * @param {{path?: string, taskId?: string|null, cause?: unknown, context?: object}} [options]
   */
  constructor(message, options = {}) {
    super(message, {
      code: 'VALIDATION_ERROR',
      taskId: options.taskId,
      cause: options.cause,
      context: options.context,
    });
    this.path = options.path ?? null;
  }
}

/** The same task id was added twice. */
export class DuplicateTaskError extends ValidationError {
  /**
   * @param {string} taskId
   * @param {string[]} [existingDependencies]
   */
  constructor(taskId, existingDependencies = []) {
    super(`Task "${taskId}" already exists (existing dependencies: ${
      existingDependencies.length > 0 ? existingDependencies.join(', ') : 'none'
    })`, { path: 'id', taskId });
    this.code = 'DUPLICATE_TASK';
    this.existingDependencies = [...existingDependencies];
  }
}

/** A task depends on an id that is not in the graph. */
export class MissingDependencyError extends ValidationError {
  /**
   * @param {string} taskId Task that declares the dependency.
   * @param {string} dependency The unknown id.
   * @param {string[]} [available] Ids currently in the graph (truncated).
   */
  constructor(taskId, dependency, available = []) {
    const hint = available.length > 0 ? ` Known tasks: ${available.slice(0, 10).join(', ')}.` : '';
    super(`Task "${taskId}" depends on "${dependency}", which does not exist.${hint}`, {
      path: 'deps',
      taskId,
    });
    this.code = 'MISSING_DEPENDENCY';
    this.dependency = dependency;
    this.available = [...available];
  }
}

/** A task lists itself as a dependency. */
export class SelfDependencyError extends ValidationError {
  /** @param {string} taskId */
  constructor(taskId) {
    super(`Task "${taskId}" cannot depend on itself`, { path: 'deps', taskId });
    this.code = 'SELF_DEPENDENCY';
    this.dependency = taskId;
  }
}

/** The graph contains a cycle; `path` shows it from start to repeat. */
export class CycleError extends ValidationError {
  /** @param {string[]} path Cycle path, e.g. `['a', 'b', 'a']`. */
  constructor(path) {
    super(`Circular dependency detected: ${path.join(' -> ')}`, { path: 'deps', taskId: path[0] ?? null });
    this.code = 'CYCLE';
    this.path_ = [...path];
    this.cycle = [...path];
  }
}

/** Removing a task that other tasks still depend on (without `cascade`). */
export class DependentsExistError extends ValidationError {
  /**
   * @param {string} taskId
   * @param {string[]} dependents
   */
  constructor(taskId, dependents) {
    super(`Cannot remove "${taskId}": still required by ${dependents.join(', ')}`, {
      path: 'id',
      taskId,
    });
    this.code = 'DEPENDENTS_EXIST';
    this.dependents = [...dependents];
  }
}

/** A task failed and its original error is wrapped with execution context. */
export class TaskExecutionError extends TaskGridError {
  /**
   * @param {string} taskId
   * @param {unknown} cause Original handler error.
   * @param {{phase?: string, attempt?: number, dependencies?: string[], summary?: object}} [options]
   */
  constructor(taskId, cause, options = {}) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Task "${taskId}" failed in ${options.phase ?? 'handler'}: ${reason}`, {
      code: 'TASK_FAILED',
      taskId,
      cause,
      context: {
        phase: options.phase ?? 'handler',
        attempt: options.attempt ?? 1,
        dependencies: options.dependencies ?? [],
      },
    });
    this.phase = options.phase ?? 'handler';
    this.attempt = options.attempt ?? 1;
    this.dependencies = [...(options.dependencies ?? [])];
    /** Partial summary of the run when it aborted. */
    this.summary = options.summary ?? null;
  }
}

/** A task exceeded its configured timeout. */
export class TaskTimeoutError extends TaskGridError {
  /**
   * @param {string} taskId
   * @param {number} timeoutMs
   * @param {number} [attempt]
   */
  constructor(taskId, timeoutMs, attempt = 1) {
    super(`Task "${taskId}" exceeded its timeout of ${timeoutMs}ms`, {
      code: 'TASK_TIMEOUT',
      taskId,
      context: { timeoutMs, attempt },
    });
    this.timeoutMs = timeoutMs;
    this.attempt = attempt;
  }
}

/** The run was cancelled through a cancellation token or abort signal. */
export class TaskCancelledError extends TaskGridError {
  /**
   * @param {string} reason
   * @param {{taskId?: string|null, summary?: object}} [options]
   */
  constructor(reason = 'Execution cancelled', options = {}) {
    super(reason, { code: 'CANCELLED', taskId: options.taskId ?? null });
    this.summary = options.summary ?? null;
  }
}

/** An execution hook threw; hooks must never take down the run silently. */
export class HookError extends TaskGridError {
  /**
   * @param {string} hookName
   * @param {unknown} cause
   */
  constructor(hookName, cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Hook "${hookName}" threw: ${reason}`, { code: 'HOOK_ERROR', cause });
    this.hookName = hookName;
  }
}
