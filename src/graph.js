/**
 * Dependency graph of tasks.
 *
 * Responsibilities:
 *  - validated mutation (add / remove / batch add is atomic),
 *  - duplicate, self-dependency and missing-dependency detection,
 *  - deterministic topological ordering (iterative Kahn's algorithm, so deep
 *    graphs cannot overflow the call stack),
 *  - cycle detection that reports the actual cycle path,
 *  - inspection helpers (waves, depth, dependents, subgraphs, JSON export).
 *
 * The graph never executes anything: execution lives in `runner.js`.
 */

import { ValidationError,
  CycleError,
  DependentsExistError,
  DuplicateTaskError,
  MissingDependencyError,
} from './errors.js';
import { assertTaskId } from './validation.js';
import { createTask } from './task.js';

export class TaskGraph {
  /**
   * @param {{now?: () => number}} [context] Clock injection used by `createTask`.
   */
  constructor(context = {}) {
    /** @type {Map<string, import('./task.js').TaskDescriptor>} */
    this.nodes = new Map();
    /** @type {Map<string, Set<string>>} Reverse edges: dependency -> dependents. */
    this.reverse = new Map();
    this.now = typeof context.now === 'function' ? context.now : Date.now;
  }

  /** @returns {number} Number of tasks in the graph. */
  get size() {
    return this.nodes.size;
  }

  /**
   * Add a single task.
   *
   * @param {string} id Task id.
   * @param {object|string[]} [definition] Dependency array, or a full definition
   *   `{ deps|dependencies, handler, meta, timeoutMs, retries, priority }`.
   * @returns {this}
   * @throws {DuplicateTaskError} When the id already exists.
   * @throws {import('./errors.js').ValidationError} When the input is invalid.
   */
  addTask(id, definition = []) {
    const normalized = normalizeDefinition(id, definition);
    if (this.nodes.has(normalized.id)) {
      throw new DuplicateTaskError(normalized.id, this.nodes.get(normalized.id).dependencies);
    }
    // Validate before touching any structure: dependencies may be checked
    // against each other inside the batch, existence is checked by `validate`
    // or when the graph is executed.
    const task = createTask(normalized, { now: this.now });
    this.nodes.set(task.id, task);
    // Other tasks may already have declared a dependency on this id before it
    // existed: never wipe dependents that were recorded early.
    if (!this.reverse.has(task.id)) this.reverse.set(task.id, new Set());
    for (const dep of task.dependencies) {
      if (!this.reverse.has(dep)) this.reverse.set(dep, new Set());
      this.reverse.get(dep).add(task.id);
    }
    return this;
  }

  /**
   * Add several tasks atomically: either every task is added or none is.
   *
   * @param {Array<{id: string, deps?: string[], handler?: Function, meta?: object}>|Record<string, object>} definitions
   * @returns {this}
   * @throws {DuplicateTaskError} If a duplicate id is present inside the batch
   *   or already exists in the graph.
   */
  addTasks(definitions) {
    const list = Array.isArray(definitions)
      ? definitions
      : Object.entries(definitions ?? {}).map(([id, value]) =>
          value && typeof value === 'object' && !Array.isArray(value) ? { id, ...value } : { id, deps: value },
        );
    if (!Array.isArray(list)) {
      throw new ValidationError('addTasks expects an array or an object map', { path: 'definitions' });
    }

    const staged = [];
    const seen = new Set(this.nodes.keys());
    for (const definition of list) {
      const normalized = normalizeDefinition(definition?.id, definition);
      if (seen.has(normalized.id)) {
        const existing = this.nodes.get(normalized.id);
        throw new DuplicateTaskError(normalized.id, existing ? existing.dependencies : []);
      }
      seen.add(normalized.id);
      staged.push(createTask(normalized, { now: this.now }));
    }

    for (const task of staged) {
      this.nodes.set(task.id, task);
      if (!this.reverse.has(task.id)) this.reverse.set(task.id, new Set());
    }
    for (const task of staged) {
      for (const dep of task.dependencies) {
        if (!this.reverse.has(dep)) this.reverse.set(dep, new Set());
        this.reverse.get(dep).add(task.id);
      }
    }
    return this;
  }

  /**
   * Remove a task.
   *
   * @param {string} id
   * @param {{cascade?: boolean}} [options] Remove dependents too (default false).
   * @returns {string[]} Ids that were removed (the target plus cascaded ones).
   * @throws {MissingDependencyError|DependentsExistError|ValidationError}
   */
  removeTask(id, options = {}) {
    assertTaskId(id);
    if (!this.nodes.has(id)) {
      throw new ValidationError(`Task "${id}" does not exist`, { path: 'id', taskId: id });
    }
    const dependents = this.dependentsOf(id);
    if (dependents.length > 0 && !options.cascade) {
      throw new DependentsExistError(id, dependents);
    }

    const removed = [];
    const queue = [id];
    const seen = new Set();
    while (queue.length > 0) {
      const current = queue.shift();
      if (seen.has(current) || !this.nodes.has(current)) continue;
      seen.add(current);
      for (const dependent of this.dependentsOf(current)) queue.push(dependent);
      removed.push(current);
    }

    for (const taskId of removed) {
      const task = this.nodes.get(taskId);
      for (const dep of task.dependencies) {
        this.reverse.get(dep)?.delete(taskId);
      }
      this.nodes.delete(taskId);
      this.reverse.delete(taskId);
    }
    // Drop reverse entries that no longer point at anything.
    for (const [key, values] of this.reverse) {
      if (values.size === 0 && !this.nodes.has(key)) this.reverse.delete(key);
    }
    return removed;
  }

  /**
   * @param {string} id
   * @returns {import('./task.js').TaskDescriptor|undefined}
   */
  getTask(id) {
    return this.nodes.get(id);
  }

  /** @param {string} id @returns {boolean} */
  hasTask(id) {
    return this.nodes.has(id);
  }

  /** @returns {string[]} Task ids in insertion order. */
  taskIds() {
    return [...this.nodes.keys()];
  }

  /** @returns {import('./task.js').TaskDescriptor[]} Tasks in insertion order. */
  tasks() {
    return [...this.nodes.values()];
  }

  /**
   * @param {string} id
   * @returns {string[]} Ids this task depends on (insertion order preserved).
   */
  dependenciesOf(id) {
    const task = this.mustGet(id);
    return [...task.dependencies];
  }

  /**
   * @param {string} id
   * @returns {string[]} Ids that depend on this task, sorted for determinism.
   */
  dependentsOf(id) {
    this.mustGet(id);
    return [...(this.reverse.get(id) ?? [])].sort();
  }

  /**
   * Longest dependency chain ending at `id`, measured in edges.
   *
   * Iterative (no recursion) so graphs thousands of levels deep are fine.
   *
   * @param {string} id
   * @returns {number}
   */
  depthOf(id) {
    this.mustGet(id);
    const memo = new Map();
    const stack = [{ id, state: 0 }];
    /** Frames entered but not yet exited: real ancestors, i.e. cycles. */
    const entered = new Set();
    /** Ids with a queued (not yet entered) frame, to avoid duplicates. */
    const queued = new Set([id]);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (frame.state === 1) {
        stack.pop();
        entered.delete(frame.id);
        queued.delete(frame.id);
        let depth = 0;
        for (const dep of this.nodes.get(frame.id).dependencies) {
          depth = Math.max(depth, (memo.get(dep) ?? 0) + 1);
        }
        memo.set(frame.id, depth);
        continue;
      }
      frame.state = 1;
      entered.add(frame.id);
      for (const dep of this.nodes.get(frame.id).dependencies) {
        if (entered.has(dep)) {
          // An ancestor we depend on: report the cycle instead of looping.
          const from = stack.findIndex((entry) => entry.id === dep && entry.state === 1);
          const path = [...stack.slice(from).map((entry) => entry.id), dep];
          throw new CycleError(path);
        }
        if (memo.has(dep) || queued.has(dep)) continue;
        if (!this.nodes.has(dep)) {
          throw new MissingDependencyError(frame.id, dep, this.taskIds());
        }
        queued.add(dep);
        stack.push({ id: dep, state: 0 });
      }
    }
    return memo.get(id) ?? 0;
  }

  /**
   * Deterministic topological order (dependencies first).
   *
   * Uses Kahn's algorithm with a stable tie-break on original insertion order,
   * so the same graph always produces the same order regardless of Map
   * iteration quirks in caller code.
   *
   * @returns {string[]} Ordered task ids.
   * @throws {MissingDependencyError} When a dependency is not in the graph.
   * @throws {CycleError} When the graph contains a cycle (with the cycle path).
   */
  executionOrder() {
    this.validate();
    const ids = this.taskIds();
    const rank = new Map(ids.map((id, index) => [id, index]));

    const indegree = new Map();
    for (const id of ids) indegree.set(id, this.nodes.get(id).dependencies.length);

    // Ready set kept sorted by insertion rank for determinism.
    const ready = ids.filter((id) => indegree.get(id) === 0).sort(byRank(rank));
    const order = [];

    while (ready.length > 0) {
      const id = ready.shift();
      order.push(id);
      for (const dependent of this.reverse.get(id) ?? []) {
        const remaining = indegree.get(dependent) - 1;
        indegree.set(dependent, remaining);
        if (remaining === 0) {
          ready.push(dependent);
          ready.sort(byRank(rank));
        }
      }
    }

    if (order.length !== ids.length) {
      const remaining = ids.filter((id) => !order.includes(id));
      throw new CycleError(findCycle(this, remaining));
    }
    return order;
  }

  /**
   * Group tasks into dependency levels ("waves"): every task in wave `n` only
   * depends on tasks in waves `< n`.
   *
   * @returns {string[][]}
   * @throws {MissingDependencyError|CycleError}
   */
  waves() {
    const order = this.executionOrder();
    const depth = new Map();
    const waves = [];
    for (const id of order) {
      let level = 0;
      for (const dep of this.nodes.get(id).dependencies) {
        level = Math.max(level, (depth.get(dep) ?? 0) + 1);
      }
      depth.set(id, level);
      if (!waves[level]) waves[level] = [];
      waves[level].push(id);
    }
    return waves;
  }

  /**
   * Weakly connected components: groups of tasks linked by dependencies
   * when direction is ignored. Two tasks share a subgraph when you can walk
   * between them following edges either way.
   *
   * Useful for partitioning a large pipeline, spotting isolated tasks and
   * deciding which parts of a schedule can run as separate jobs.
   *
   * @returns {string[][]} One array of task ids per component. Ids inside a
   *   component are ordered by graph insertion order, and components are
   *   ordered by their first member - so the result is deterministic.
   */
  subgraphs() {
    const ids = this.taskIds();
    const rank = new Map(ids.map((id, index) => [id, index]));
    const remaining = new Set(ids);
    const components = [];
    while (remaining.size > 0) {
      const start = remaining.values().next().value;
      remaining.delete(start);
      const component = [];
      const stack = [start];
      while (stack.length > 0) {
        const id = stack.pop();
        component.push(id);
        // Walk dependencies and dependents: direction does not matter here.
        const neighbours = [
          ...this.nodes.get(id).dependencies,
          ...(this.reverse.get(id) ?? []),
        ];
        for (const neighbour of neighbours) {
          if (remaining.has(neighbour)) {
            remaining.delete(neighbour);
            stack.push(neighbour);
          }
        }
      }
      component.sort((a, b) => rank.get(a) - rank.get(b));
      components.push(component);
    }
    components.sort((a, b) => rank.get(a[0]) - rank.get(b[0]));
    return components;
  }

  /**
   * Full structural validation without producing an order.
   *
   * @returns {{ok: true} | never}
   * @throws {MissingDependencyError|CycleError}
   */
  validate() {
    const ids = this.taskIds();
    const idSet = new Set(ids);
    for (const task of this.nodes.values()) {
      for (const dep of task.dependencies) {
        if (!idSet.has(dep)) {
          throw new MissingDependencyError(task.id, dep, ids);
        }
      }
    }
    // Cycle detection: Kahn's algorithm over the same data as executionOrder.
    const indegree = new Map(ids.map((id) => [id, this.nodes.get(id).dependencies.length]));
    const queue = ids.filter((id) => indegree.get(id) === 0);
    let visited = 0;
    while (queue.length > 0) {
      const id = queue.shift();
      visited += 1;
      for (const dependent of this.reverse.get(id) ?? []) {
        const remaining = indegree.get(dependent) - 1;
        indegree.set(dependent, remaining);
        if (remaining === 0) queue.push(dependent);
      }
    }
    if (visited !== ids.length) {
      const remaining = ids.filter((id) => indegree.get(id) > 0);
      throw new CycleError(findCycle(this, remaining));
    }
    return { ok: true };
  }

  /**
   * Would adding `deps` to `id` create a cycle?
   *
   * @param {string} id Task id (may or may not exist yet).
   * @param {string[]} deps Candidate dependencies.
   * @returns {boolean}
   */
  wouldCreateCycle(id, deps) {
    // id reaches itself if any dependency can reach id through existing edges.
    const stack = [...(deps ?? [])];
    const seen = new Set();
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === id) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      const task = this.nodes.get(current);
      if (task) stack.push(...task.dependencies);
    }
    return false;
  }

  /**
   * Structural snapshot for debugging and reporting.
   *
   * @returns {{nodeCount: number, edgeCount: number, nodes: {id: string, dependencies: string[], dependents: string[]}[], waves: string[][], maxDepth: number}}
   */
  inspect() {
    const ids = this.taskIds();
    let edgeCount = 0;
    let maxDepth = 0;
    const nodes = ids.map((id) => {
      const task = this.nodes.get(id);
      edgeCount += task.dependencies.length;
      const depth = this.depthOf(id);
      maxDepth = Math.max(maxDepth, depth);
      return { id, dependencies: [...task.dependencies], dependents: this.dependentsOf(id) };
    });
    const waves = this.waves();
    return { nodeCount: ids.length, edgeCount, nodes, waves, maxDepth };
  }

  /** @returns {{nodes: {id: string, dependencies: string[]}[], edges: [string, string][]}} */
  toJSON() {
    const edges = [];
    for (const task of this.nodes.values()) {
      for (const dep of task.dependencies) edges.push([dep, task.id]);
    }
    return {
      nodes: this.taskIds().map((id) => ({ id, dependencies: [...this.nodes.get(id).dependencies] })),
      edges,
    };
  }

  /**
   * Rebuild a graph from {@link TaskGraph.toJSON} output, from an equivalent
   * `{nodes, edges}` payload, or from a plain array of task definitions
   * (the same shape `addTasks` accepts).
   *
   * Node objects may carry `dependencies` (or `deps`); when neither is present
   * the dependencies are derived from the `edges` pairs (`[from, to]`).
   * Descriptor extras (`handler`, `priority`, `timeoutMs`, `retries`, `meta`)
   * survive the round trip when they are present.
   *
   * @param {{nodes?: object[], edges?: [string, string][]}|object[]} json
   * @param {{now?: () => number}} [context] Clock injection, as the constructor.
   * @returns {TaskGraph}
   * @throws {ValidationError} When the payload is malformed or references
   *   unknown tasks.
   */
  static fromJSON(json, context = {}) {
    const graph = new TaskGraph(context);
    if (Array.isArray(json)) {
      graph.addTasks(json);
      graph.validate();
      return graph;
    }
    if (!json || typeof json !== 'object' || !Array.isArray(json.nodes)) {
      throw new ValidationError(
        'fromJSON expects { nodes: [...] } (or an array of task definitions)',
        { path: 'json' },
      );
    }

    /** @type {Map<string, string[]>} Dependencies derived from `edges`. */
    const edgeDeps = new Map();
    if (json.edges !== undefined) {
      if (!Array.isArray(json.edges)) {
        throw new ValidationError('"edges" must be an array of [from, to] pairs', {
          path: 'json.edges',
        });
      }
      json.edges.forEach((edge, index) => {
        if (
          !Array.isArray(edge) ||
          edge.length !== 2 ||
          typeof edge[0] !== 'string' ||
          typeof edge[1] !== 'string'
        ) {
          throw new ValidationError(`edges[${index}] must be a [from, to] pair of task ids`, {
            path: `json.edges[${index}]`,
          });
        }
        const [from, to] = edge;
        if (!edgeDeps.has(to)) edgeDeps.set(to, []);
        edgeDeps.get(to).push(from);
      });
    }

    const definitions = json.nodes.map((node, index) => {
      if (!node || typeof node !== 'object' || typeof node.id !== 'string') {
        throw new ValidationError(`nodes[${index}] must be an object with a string id`, {
          path: `json.nodes[${index}]`,
        });
      }
      const deps = Array.isArray(node.dependencies)
        ? node.dependencies
        : Array.isArray(node.deps)
          ? node.deps
          : edgeDeps.get(node.id) ?? [];
      return {
        id: node.id,
        deps,
        ...(node.handler !== undefined ? { handler: node.handler } : {}),
        ...(node.priority !== undefined ? { priority: node.priority } : {}),
        ...(node.timeoutMs !== undefined ? { timeoutMs: node.timeoutMs } : {}),
        ...(node.retries !== undefined ? { retries: node.retries } : {}),
        ...(node.meta !== undefined ? { meta: node.meta } : {}),
      };
    });
    graph.addTasks(definitions);
    graph.validate();
    return graph;
  }

  /** @returns {TaskGraph} A deep copy (task descriptors are shared, frozen). */
  clone() {
    const copy = new TaskGraph({ now: this.now });
    copy.addTasks(this.tasks().map((task) => ({
      id: task.id,
      deps: [...task.dependencies],
      handler: task.handler,
      meta: { ...task.meta },
      timeoutMs: task.timeoutMs ?? undefined,
      retries: task.retries ? { ...task.retries } : undefined,
      priority: task.priority,
    })));
    return copy;
  }

  /**
   * @param {string} id
   * @returns {import('./task.js').TaskDescriptor}
   * @throws {ValidationError} When the task does not exist.
   */
  mustGet(id) {
    const task = this.nodes.get(id);
    if (!task) {
      throw new ValidationError(`Task "${id}" does not exist`, { path: 'id', taskId: id });
    }
    return task;
  }
}

/**
 * @param {string} id
 * @param {object|string[]} definition
 * @returns {object}
 */
function normalizeDefinition(id, definition) {
  if (Array.isArray(definition)) {
    return { id, deps: definition };
  }
  if (definition === null || definition === undefined) {
    return { id };
  }
  if (typeof definition !== 'object') {
    throw new ValidationError(
      `Task definition for "${String(id)}" must be an array of dependencies or an object`,
      { path: 'definition', taskId: typeof id === 'string' ? id : null },
    );
  }
  return { id, ...definition };
}

/**
 * @param {Map<string, number>} rank
 * @returns {(a: string, b: string) => number}
 */
function byRank(rank) {
  return (a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
}

/**
 * Extract one concrete cycle from the nodes that survived Kahn's algorithm.
 *
 * Iterative DFS with an explicit stack; returns `[a, b, a]`.
 *
 * @param {TaskGraph} graph
 * @param {string[]} candidates Nodes that still have unresolved dependencies.
 * @returns {string[]}
 */
function findCycle(graph, candidates) {
  const candidateSet = new Set(candidates);
  const start = candidates[0];
  const path = [];
  const onPath = new Set();
  const stack = [{ id: start, index: 0 }];

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (!onPath.has(frame.id)) {
      onPath.add(frame.id);
      path.push(frame.id);
    }
    const deps = graph.nodes.get(frame.id).dependencies.filter((dep) => candidateSet.has(dep));
    if (frame.index >= deps.length) {
      stack.pop();
      onPath.delete(frame.id);
      path.pop();
      continue;
    }
    const next = deps[frame.index];
    frame.index += 1;
    if (onPath.has(next)) {
      const from = path.indexOf(next);
      return [...path.slice(from), next];
    }
    stack.push({ id: next, index: 0 });
  }
  return [...candidates, candidates[0]];
}

