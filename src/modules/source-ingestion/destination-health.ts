import type { DestinationResult } from "./check-destination.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Evidence belongs to an exact destination; attempts never manufacture a successful check. */
export type DestinationHealth = {
  check_status: "pending" | "valid" | "invalid";
  last_checked_at: Date | null;
  last_attempted_at: Date | null;
  next_check_at: Date | null;
  failure_count: number;
  first_failure_at: Date | null;
  failure_code: string | null;
  suppressed_at: Date | null;
  recovery_started_at: Date | null;
  recovery_successes: number;
};

export const pendingDestinationHealth = (): DestinationHealth => ({
  check_status: "pending", last_checked_at: null, last_attempted_at: null, next_check_at: null,
  failure_count: 0, first_failure_at: null, failure_code: null, suppressed_at: null,
  recovery_started_at: null, recovery_successes: 0,
});

export function destinationIsCurrent(state: DestinationHealth, at: Date): boolean {
  return state.check_status === "valid" && state.suppressed_at === null && state.last_checked_at !== null &&
    state.last_checked_at.getTime() > at.getTime() - DAY && state.last_checked_at.getTime() <= at.getTime();
}

export function advanceDestinationHealth(previous: DestinationHealth, result: DestinationResult, at: Date): DestinationHealth {
  if (!Number.isFinite(at.getTime())) throw new Error("Invalid destination clock");
  // Older concurrent checks and repeated application of one outcome cannot undo newer evidence.
  if (previous.last_attempted_at && previous.last_attempted_at.getTime() >= at.getTime()) return previous;
  const next = { ...previous, last_attempted_at: at };
  if (result.status === "valid") {
    if (previous.suppressed_at) {
      const first = previous.recovery_started_at ?? at;
      const successes = Math.min(2, previous.recovery_successes + 1);
      if (successes < 2 || at.getTime() - first.getTime() < HOUR) {
        return { ...next, check_status: "pending", last_checked_at: at, failure_code: null,
          recovery_started_at: first, recovery_successes: successes, next_check_at: new Date(at.getTime() + HOUR) };
      }
    }
    return { ...next, check_status: "valid", last_checked_at: at, failure_count: 0,
      first_failure_at: null, failure_code: null, suppressed_at: null,
      recovery_started_at: null, recovery_successes: 0, next_check_at: new Date(at.getTime() + DAY) };
  }
  const first = previous.first_failure_at ?? at;
  const failures = Math.min(2_147_483_647, previous.failure_count + 1);
  const suppressed = previous.suppressed_at ?? (result.status === "invalid" ||
    (failures >= 3 && at.getTime() - first.getTime() >= DAY) ? at : null);
  const retainValidEvidence = suppressed === null && destinationIsCurrent(previous, at);
  return { ...next, check_status: suppressed ? "invalid" : retainValidEvidence ? "valid" : "pending",
    last_checked_at: retainValidEvidence ? previous.last_checked_at : at,
    failure_count: failures, first_failure_at: first, failure_code: result.code, suppressed_at: suppressed,
    recovery_started_at: null, recovery_successes: 0,
    next_check_at: new Date(suppressed ? at.getTime() + HOUR : Math.max(at.getTime() + HOUR,
      failures >= 2 ? first.getTime() + DAY : at.getTime())) };
}
