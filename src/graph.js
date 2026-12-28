/** Directed acyclic task graph with deterministic topological ordering. */
export class TaskGraph {
  constructor() { this.nodes = new Map(); }

  addTask(id, deps = []) {
    if (typeof id !== "string" || !id.trim()) throw new TypeError("Task id is required");
    if (!Array.isArray(deps)) throw new TypeError("Dependencies must be an array");
    if (deps.some((dep) => typeof dep !== "string" || !dep.trim())) {
      throw new TypeError("Dependency ids must be non-empty strings");
    }
    if (new Set(deps).size !== deps.length) throw new Error(`Duplicate dependency for ${id}`);
    this.nodes.set(id, new Set(deps));
    return this;
  }

  removeTask(id) {
    if (!this.nodes.has(id)) return false;
    for (const [task, deps] of this.nodes) {
      if (deps.has(id)) throw new Error(`Cannot remove ${id}; required by ${task}`);
    }
    return this.nodes.delete(id);
  }

  executionOrder() {
    const indegree = new Map([...this.nodes.keys()].map((id) => [id, 0]));
    const dependents = new Map([...this.nodes.keys()].map((id) => [id, []]));
    for (const [id, deps] of this.nodes) {
      for (const dep of deps) {
        if (!this.nodes.has(dep)) throw new Error(`Missing dependency: ${dep}`);
        indegree.set(id, indegree.get(id) + 1);
        dependents.get(dep).push(id);
      }
    }
    const ready = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id).sort();
    const order = [];
    while (ready.length) {
      const id = ready.shift();
      order.push(id);
      for (const child of dependents.get(id).sort()) {
        indegree.set(child, indegree.get(child) - 1);
        if (indegree.get(child) === 0) {
          ready.push(child);
          ready.sort();
        }
      }
    }
    if (order.length !== this.nodes.size) {
      const cycleNodes = [...indegree].filter(([, degree]) => degree > 0).map(([id]) => id);
      throw new Error(`Cycle detected involving: ${cycleNodes.join(", ")}`);
    }
    return order;
  }

  get size() { return this.nodes.size; }
}