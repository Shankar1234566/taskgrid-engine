/** Execute task handlers in dependency order and retain per-task results. */
export async function runSchedule(graph, handlers, options = {}) {
  if (!graph || typeof graph.executionOrder !== "function") throw new TypeError("A TaskGraph is required");
  if (!handlers || typeof handlers !== "object") throw new TypeError("Handlers must be an object");
  const { stopOnError = true, onTaskStart, onTaskComplete, onTaskError } = options;
  const order = graph.executionOrder();
  const results = Object.create(null);
  const errors = Object.create(null);
  for (const id of order) {
    const handler = handlers[id];
    if (typeof handler !== "function") continue;
    try {
      onTaskStart?.(id);
      results[id] = await handler(Object.freeze({ ...results }), id);
      onTaskComplete?.(id, results[id]);
    } catch (error) {
      errors[id] = error;
      onTaskError?.(id, error);
      if (stopOnError) {
        error.taskId = id;
        throw error;
      }
    }
  }
  return { order, results, errors, succeeded: Object.keys(errors).length === 0 };
}