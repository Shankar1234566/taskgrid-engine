export async function runSchedule(graph, handlers) {
  const order = graph.executionOrder();
  const results = {};
  for (const id of order) {
    if (typeof handlers[id] === 'function') results[id] = await handlers[id](results);
  }
  return { order, results };
}
