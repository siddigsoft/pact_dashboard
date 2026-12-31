// One more try for a read that stalled or lost its connection. Never use it for saving.
const STALLED = /abort|failed to fetch|networkerror|load failed|timeout/i;

export async function readAgain<T extends { error: { message: string } | null }>(run: () => PromiseLike<T>): Promise<T> {
  const first = await run();
  return first.error && STALLED.test(first.error.message) ? run() : first;
}

export const plainError = (message: string) =>
  STALLED.test(message) ? 'The server took too long to answer. Check your internet connection, then try again.' : message;
