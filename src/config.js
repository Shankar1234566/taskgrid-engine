/**
 * Declarative schedule configuration.
 *
 * A pipeline can be described in JSON instead of hand-written JavaScript:
 *
 * ```json
 * {
 *   "version": 1,
 *   "name": "release",
 *   "defaults": { "concurrency": 4, "timeoutMs": 30000, "retries": 1 },
 *   "tasks": [
 *     { "id": "build", "handler": "./tasks/build.js" },
 *     { "id": "test", "deps": ["build"], "handler": "./tasks/test.js#run" }
 *   ]
 * }
 * ```
 *
 * `retries` accepts either a policy object (`{ "maxAttempts": 3 }`) or a plain
 * number of retries after the first attempt (`1` means "up to 2 attempts").
 *
 * Handler strings are `"<module specifier>"` or `"<module specifier>#<export name>"`;
 * the specifier is resolved relative to the directory that contains the config
 * file. The export defaults to `default`.
 *
 * This module is pure validation plus one dynamic-import step
 * (`resolveHandlerModules`); execution stays in `runner.js`.
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve as resolvePath } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ValidationError } from './errors.js';
import { TaskGraph } from './graph.js';
import {
  assertBoolean,
  assertDependencies,
  assertInteger,
  assertTaskId,
} from './validation.js';
import { createRetryPolicy } from './retry.js';

/** Config schema version understood by this build. */
export const CONFIG_VERSION = 1;

/** Keys allowed at the top level of a config file. */
export const CONFIG_KEYS = Object.freeze(['version', 'name', 'defaults', 'tasks']);

/** Keys allowed under `defaults`. */
export const DEFAULT_KEYS = Object.freeze([
  'concurrency',
  'timeoutMs',
  'retries',
  'failFast',
  'continueOnError',
  'requireHandlers',
]);

/** Keys allowed on a single task entry. */
export const TASK_CONFIG_KEYS = Object.freeze([
  'id',
  'deps',
  'handler',
  'priority',
  'timeoutMs',
  'retries',
  'meta',
]);

/**
 * Validate a raw config object. Never throws: every problem is collected so
 * the caller can report all of them at once.
 *
 * @param {unknown} raw Parsed JSON (or any value).
 * @returns {{ok: boolean, errors: {path: string, message: string}[], warnings: string[], config: object|null}}
 *   `config` is the normalised, frozen-shape config and is only present when
 *   `ok` is true.
 */
export function validateScheduleConfig(raw) {
  const errors = [];
  const warnings = [];
  const push = (path, message) => errors.push({ path, message });

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    push('', 'config must be a JSON object');
    return { ok: false, errors, warnings, config: null };
  }

  for (const key of Object.keys(raw)) {
    if (!CONFIG_KEYS.includes(key)) {
      push(key, `Unknown config key "${key}". Supported keys: ${CONFIG_KEYS.join(', ')}`);
    }
  }

  const version = raw.version ?? CONFIG_VERSION;
  if (version !== CONFIG_VERSION) {
    push('version', `Unsupported config version ${JSON.stringify(version)}; expected ${CONFIG_VERSION}`);
  }

  let name = null;
  if (raw.name != null) {
    if (typeof raw.name !== 'string' || raw.name.length === 0 || raw.name.length > 100) {
      push('name', 'name must be a string of 1-100 characters');
    } else {
      name = raw.name;
    }
  }

  const defaults = {};
  if (raw.defaults !== undefined && raw.defaults !== null) {
    if (typeof raw.defaults !== 'object' || Array.isArray(raw.defaults)) {
      push('defaults', 'defaults must be an object');
    } else {
      for (const [key, value] of Object.entries(raw.defaults)) {
        if (!DEFAULT_KEYS.includes(key)) {
          push(`defaults.${key}`, `Unknown default "${key}". Supported: ${DEFAULT_KEYS.join(', ')}`);
          continue;
        }
        try {
          if (key === 'concurrency') defaults.concurrency = assertInteger(value, 'defaults.concurrency', { min: 1, max: 64 });
          else if (key === 'timeoutMs') defaults.timeoutMs = assertInteger(value, 'defaults.timeoutMs', { min: 1, max: 86_400_000 });
          else if (key === 'retries') defaults.retries = createRetryPolicy(value);
          else defaults[key] = assertBoolean(value, `defaults.${key}`);
        } catch (error) {
          push(`defaults.${key}`, error.message);
        }
      }
    }
  }

  const tasks = [];
  if (!Array.isArray(raw.tasks)) {
    push('tasks', 'tasks must be an array of task definitions');
  } else if (raw.tasks.length === 0) {
    push('tasks', 'tasks must contain at least one task');
  } else {
    const seen = new Set();
    raw.tasks.forEach((entry, index) => {
      const path = `tasks[${index}]`;
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        push(path, 'task must be an object');
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!TASK_CONFIG_KEYS.includes(key)) {
          push(`${path}.${key}`, `Unknown task key "${key}". Supported: ${TASK_CONFIG_KEYS.join(', ')}`);
        }
      }

      let id;
      try {
        id = assertTaskId(entry.id);
      } catch (error) {
        push(`${path}.id`, error.message);
        return;
      }
      if (seen.has(id)) {
        push(`${path}.id`, `Duplicate task id "${id}"`);
        return;
      }
      seen.add(id);

      let deps;
      try {
        deps = assertDependencies(entry.deps ?? entry.dependencies, id);
      } catch (error) {
        push(`${path}.deps`, error.message);
        return;
      }

      let priority = 0;
      if (entry.priority != null) {
        try {
          priority = assertInteger(entry.priority, `${path}.priority`, { min: -1000, max: 1000 });
        } catch (error) {
          push(`${path}.priority`, error.message);
        }
      }

      let timeoutMs = null;
      if (entry.timeoutMs != null) {
        try {
          timeoutMs = assertInteger(entry.timeoutMs, `${path}.timeoutMs`, { min: 1, max: 86_400_000 });
        } catch (error) {
          push(`${path}.timeoutMs`, error.message);
        }
      }

      let retries = null;
      if (entry.retries != null) {
        try {
          retries = createRetryPolicy(entry.retries);
        } catch (error) {
          push(`${path}.retries`, error.message);
        }
      }

      let meta = {};
      if (entry.meta !== undefined && entry.meta !== null) {
        if (typeof entry.meta !== 'object' || Array.isArray(entry.meta)) {
          push(`${path}.meta`, 'meta must be a JSON object');
        } else {
          meta = entry.meta;
        }
      }

      let handler = null;
      if (entry.handler != null) {
        if (typeof entry.handler !== 'string' || entry.handler.trim() === '') {
          push(`${path}.handler`, 'handler must be a non-empty string like "./tasks/build.js" or "./tasks/build.js#run"');
        } else {
          handler = entry.handler.trim();
        }
      } else {
        warnings.push(`task "${id}" has no handler and will be skipped when the schedule runs`);
      }

      tasks.push({ id, deps, handler, priority, timeoutMs, retries, meta });
    });

    // Cross-reference check once every id is known.
    for (const task of tasks) {
      for (const dep of task.deps) {
        if (!seen.has(dep)) {
          push(`tasks[${task.id}].deps`, `Task "${task.id}" depends on "${dep}", which is not defined in this config`);
        }
      }
    }
  }

  const ok = errors.length === 0;
  return {
    ok,
    errors,
    warnings,
    config: ok ? { version: CONFIG_VERSION, name, defaults, tasks } : null,
  };
}

/**
 * Parse JSON text into a validated config.
 *
 * @param {string} text Raw JSON.
 * @returns {{config: object, warnings: string[]}}
 * @throws {ValidationError} On invalid JSON or invalid config; the message
 *   lists every problem and `error.context.errors` carries them structured.
 */
export function parseScheduleConfig(text) {
  if (typeof text !== 'string') {
    throw new ValidationError('parseScheduleConfig expects JSON text', { path: 'text' });
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ValidationError(`Invalid JSON: ${error.message}`, { path: 'text', cause: error });
  }
  const result = validateScheduleConfig(raw);
  if (!result.ok) {
    const detail = result.errors.map((e) => `${e.path || '<root>'}: ${e.message}`).join('; ');
    throw new ValidationError(`Invalid schedule config - ${detail}`, {
      path: 'config',
      context: { errors: result.errors },
    });
  }
  return { config: result.config, warnings: result.warnings };
}

/**
 * Read and parse a config file.
 *
 * @param {string} filePath Path to a `.json` config.
 * @returns {Promise<{config: object, warnings: string[], path: string, baseDir: string}>}
 *   `baseDir` is the absolute directory handler specifiers resolve against.
 * @throws {ValidationError} When the file cannot be read or is invalid.
 */
export async function loadScheduleConfig(filePath) {
  if (typeof filePath !== 'string' || filePath === '') {
    throw new ValidationError('loadScheduleConfig expects a file path', { path: 'filePath' });
  }
  let text;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new ValidationError(`Cannot read config file "${filePath}": ${error.message}`, {
      path: 'filePath',
      cause: error,
    });
  }
  const { config, warnings } = parseScheduleConfig(text);
  const absolute = resolvePath(filePath);
  return { config, warnings, path: absolute, baseDir: dirname(absolute) };
}

/**
 * Build a runnable graph from a validated config.
 *
 * @param {object} config Output of {@link validateScheduleConfig} / {@link parseScheduleConfig}.
 * @param {{handlers?: Record<string, Function>}} [options] Pre-resolved
 *   handlers keyed by task id (from {@link resolveHandlerModules} or supplied
 *   directly, which is handy in tests).
 * @returns {{graph: TaskGraph, warnings: string[]}}
 * @throws {ValidationError} When the config is not valid.
 */
export function buildGraph(config, options = {}) {
  const check = validateScheduleConfig(config);
  if (!check.ok) {
    const detail = check.errors.map((e) => `${e.path || '<root>'}: ${e.message}`).join('; ');
    throw new ValidationError(`Invalid schedule config - ${detail}`, {
      path: 'config',
      context: { errors: check.errors },
    });
  }
  const handlers = options.handlers ?? {};
  const graph = new TaskGraph();
  const warnings = [];
  for (const task of check.config.tasks) {
    const handler = typeof handlers[task.id] === 'function' ? handlers[task.id] : null;
    if (!handler && task.handler) {
      warnings.push(`task "${task.id}" references handler "${task.handler}" that was not resolved`);
    }
    graph.addTask(task.id, {
      deps: task.deps,
      handler,
      priority: task.priority,
      timeoutMs: task.timeoutMs ?? undefined,
      retries: task.retries ?? undefined,
      meta: task.meta,
    });
  }
  return { graph, warnings };
}

/**
 * Map `defaults` from a config onto `runSchedule` options.
 *
 * @param {object} config Validated config.
 * @param {object} [overrides] CLI/user overrides applied last (they win).
 * @returns {object} Options object accepted by `runSchedule` (after
 *   `normalizeRunOptions`).
 */
export function runOptionsFromConfig(config, overrides = {}) {
  const source = config?.defaults ?? {};
  const options = {};
  if (source.concurrency !== undefined) options.concurrency = source.concurrency;
  if (source.timeoutMs !== undefined) options.defaultTimeoutMs = source.timeoutMs;
  if (source.retries !== undefined) options.defaultRetries = source.retries;
  if (source.failFast !== undefined) options.failFast = source.failFast;
  if (source.continueOnError !== undefined) options.continueOnError = source.continueOnError;
  if (source.requireHandlers !== undefined) options.requireHandlers = source.requireHandlers;
  return { ...options, ...overrides };
}

/**
 * Split a handler string into `[specifier, exportName]`.
 *
 * @param {string} spec e.g. `"./tasks/build.js#run"`.
 * @returns {[string, string]}
 */
export function splitHandlerSpec(spec) {
  const hash = spec.lastIndexOf('#');
  if (hash === -1) return [spec, 'default'];
  const exportName = spec.slice(hash + 1) || 'default';
  return [spec.slice(0, hash), exportName];
}

/**
 * Import the modules referenced by `handler` strings and return a handler map
 * keyed by task id. Handlers supplied in `options.handlers` are used as-is and
 * not imported.
 *
 * @param {object} config Validated config.
 * @param {{baseDir?: string, handlers?: Record<string, Function>}} [options]
 *   `baseDir` defaults to the current working directory.
 * @returns {Promise<{handlers: Record<string, Function>, missing: string[]}>}
 *   `missing` lists task ids that have no handler at all (they will be
 *   skipped by the runner).
 * @throws {ValidationError} When a module cannot be imported or the named
 *   export is not a function.
 */
export async function resolveHandlerModules(config, options = {}) {
  const baseDir = options.baseDir ?? process.cwd();
  const handlers = { ...(options.handlers ?? {}) };
  const missing = [];
  for (const task of config.tasks) {
    if (typeof handlers[task.id] === 'function') continue;
    if (!task.handler) {
      missing.push(task.id);
      continue;
    }
    const [specifier, exportName] = splitHandlerSpec(task.handler);
    const href =
      specifier.startsWith('file:') || specifier.startsWith('data:')
        ? specifier
        : pathToFileURL(resolvePath(baseDir, specifier)).href;
    let loaded;
    try {
      loaded = await import(href);
    } catch (error) {
      throw new ValidationError(
        `Cannot load handler module "${specifier}" for task "${task.id}": ${error.message}`,
        { path: `tasks.${task.id}.handler`, taskId: task.id, cause: error },
      );
    }
    const fn = exportName === 'default' ? loaded.default : loaded[exportName];
    if (typeof fn !== 'function') {
      throw new ValidationError(
        `Handler export "${exportName}" from "${specifier}" for task "${task.id}" is ` +
          `${fn === undefined ? 'missing' : typeof fn}, expected a function`,
        { path: `tasks.${task.id}.handler`, taskId: task.id },
      );
    }
    handlers[task.id] = fn;
  }
  return { handlers, missing };
}
