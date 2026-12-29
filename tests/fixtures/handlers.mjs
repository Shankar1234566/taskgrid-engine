// Handler modules for the CLI/config fixtures. Each export is a plain
// task handler: it receives the runner context and returns a value.

export async function build() {
  return { artifacts: 2 };
}

export async function lint() {
  return 'lint clean';
}

export async function test({ results }) {
  return `tested ${results.build.artifacts} artifacts`;
}

export async function pack({ results }) {
  return `packed: ${results.test} / ${results.lint}`;
}

export async function boom() {
  throw new Error('intentional fixture failure');
}

export default async function fallback() {
  return 'default export';
}
