import { expect, it } from "vitest";
import { nextFranceTravailDay, yesterdayFranceTravailWindow } from "./france-travail-day.js";

it.each([
  ["2026-10-16T12:00:00Z", "2026-10-14T22:00:00Z", "2026-10-15T22:00:00Z"],
  ["2026-10-15T22:30:00Z", "2026-10-14T22:00:00Z", "2026-10-15T22:00:00Z"],
  ["2026-01-01T12:00:00Z", "2025-12-30T23:00:00Z", "2025-12-31T23:00:00Z"],
  ["2026-03-30T12:00:00Z", "2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z"],
  ["2026-10-26T12:00:00Z", "2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"],
  ["2028-03-01T12:00:00Z", "2028-02-28T23:00:00Z", "2028-02-29T23:00:00Z"],
])("resolves yesterday's Paris calendar boundaries for %s", (now, from, to) => {
  expect(yesterdayFranceTravailWindow(new Date(now))).toEqual({ from, to, endExclusive: true });
});

it.each([
  ['2026-10-16T12:00:00Z','2026-10-16T22:00:00Z'],
  ['2026-03-28T23:30:00Z','2026-03-29T22:00:00Z'],
  ['2026-10-24T22:30:00Z','2026-10-25T23:00:00Z'],
])('schedules the next calendar day after %s', (now,next)=>{
  expect(nextFranceTravailDay(new Date(now)).toISOString()).toBe(next.replace('Z','.000Z'));
});
