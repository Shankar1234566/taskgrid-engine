export class TaskGraph {
  constructor() { this.nodes = new Map(); }
  addTask(id, deps = []) {
    if (!id) throw new Error('Task id is required');
    this.nodes.set(id, new Set(deps));
  }
  executionOrder() {
    const visited = new Set(), visiting = new Set(), order = [];
    const visit = (id) => {
      if (visiting.has(id)) throw new Error('Cycle detected at ' + id);
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dep of this.nodes.get(id) || []) {
        if (!this.nodes.has(dep)) throw new Error('Missing dependency: ' + dep);
        visit(dep);
      }
      visiting.delete(id); visited.add(id); order.push(id);
    };
    for (const id of this.nodes.keys()) visit(id);
    return order;
  }
}
