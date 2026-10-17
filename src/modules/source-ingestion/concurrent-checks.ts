import { destinationCheckConcurrency } from "./check-destination.js";

/** Completion-order delivery with bounded work and no abandoned promise rejections. */
export async function* concurrentChecks<T, R>(values: readonly T[], concurrency: number,
  prepare: (value: T) => Promise<R>): AsyncGenerator<R> {
  destinationCheckConcurrency(concurrency);
  type Outcome = { index: number; value: R } | { index: number; error: unknown };
  let cursor = 0;
  const pending = new Map<number, Promise<Outcome>>();
  const launch = () => {
    const index = cursor++;
    pending.set(index, prepare(values[index]).then(value => ({ index, value }), error => ({ index, error })));
  };
  try {
    while (cursor < Math.min(concurrency, values.length)) launch();
    while (pending.size) {
      const outcome = await Promise.race(pending.values());
      pending.delete(outcome.index);
      if ("error" in outcome) throw outcome.error;
      yield outcome.value;
      if (cursor < values.length) launch();
    }
  } finally { await Promise.all(pending.values()); }
}
