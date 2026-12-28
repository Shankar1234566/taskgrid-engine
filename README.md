# TaskGrid Engine

A dependency-free JavaScript DAG scheduler for deterministic task planning and sequential execution.

## Features
- Dependency validation and deterministic topological ordering.
- Missing-dependency and cycle detection.
- Safe task removal checks.
- Sequential asynchronous handler execution.
- Immutable snapshots of prior task results.
- Lifecycle hooks and configurable error collection/stop behavior.

## Requirements
Node.js 18 or newer.

## Development
```powershell
npm test
```

## Scope
The current runner is sequential by design. It does not claim parallel execution, durable queues, distributed workers, or exactly-once delivery. Those require explicit concurrency and persistence designs.