import { expect, it } from "vitest";
import { advanceDestinationHealth, destinationIsCurrent, pendingDestinationHealth } from "./destination-health.js";
const start = new Date("2026-10-17T00:00:00Z");
const after = (milliseconds:number) => new Date(start.getTime()+milliseconds);
const valid = {status:"valid",code:"ok"} as const;
const temporary = {status:"retry",code:"server-error"} as const;
const invalid = {status:"invalid",code:"gone"} as const;
it("accepts an initial success, expires exactly at 24 hours and rejects future evidence",()=>{
  const state=advanceDestinationHealth(pendingDestinationHealth(),valid,start);
  expect(destinationIsCurrent(state,after(86_399_999))).toBe(true);
  expect(destinationIsCurrent(state,after(86_400_000))).toBe(false);
  expect(destinationIsCurrent(state,after(-1))).toBe(false);
});
it("retains prior current success on transient failure without refreshing its timestamp",()=>{
  const state=advanceDestinationHealth(advanceDestinationHealth(pendingDestinationHealth(),valid,start),temporary,after(1));
  expect(state).toMatchObject({check_status:"valid",last_checked_at:start,last_attempted_at:after(1),failure_count:1,suppressed_at:null});
  expect(destinationIsCurrent(state,after(86_400_000))).toBe(false);
});
it("requires three transient failures spanning at least 24 hours before suppression",()=>{
  let state=advanceDestinationHealth(pendingDestinationHealth(),temporary,start);
  state=advanceDestinationHealth(state,temporary,after(10));
  state=advanceDestinationHealth(state,temporary,after(20));
  expect(state.suppressed_at).toBeNull();
  state=advanceDestinationHealth(state,temporary,after(86_400_000));
  expect(state).toMatchObject({check_status:"invalid",suppressed_at:after(86_400_000)});
});
it.each(["not-found","gone","unsafe-url","unsafe-dns","redirect-policy","redirect-limit"] as const)("suppresses %s immediately",code=>{
  const state=advanceDestinationHealth(pendingDestinationHealth(),{status:"invalid",code},start);
  expect(state).toMatchObject({check_status:"invalid",suppressed_at:start});
});
it("clears auto suppression only after successes at least one hour apart; failure resets recovery",()=>{
  let state=advanceDestinationHealth(pendingDestinationHealth(),invalid,start);
  state=advanceDestinationHealth(state,valid,after(1));
  expect(state).toMatchObject({check_status:"pending",recovery_successes:1,suppressed_at:start});
  state=advanceDestinationHealth(state,valid,after(3_600_000));
  expect(state.suppressed_at).toEqual(start);
  state=advanceDestinationHealth(state,temporary,after(3_600_001));
  expect(state.recovery_successes).toBe(0);
  state=advanceDestinationHealth(state,valid,after(3_600_002));
  state=advanceDestinationHealth(state,valid,after(7_200_002));
  expect(state).toMatchObject({check_status:"valid",suppressed_at:null,failure_count:0});
});
it("does not let an older or duplicated check overwrite newer evidence or increment counters",()=>{
  const state=advanceDestinationHealth(pendingDestinationHealth(),invalid,after(100));
  expect(advanceDestinationHealth(state,valid,start)).toEqual(state);
  expect(advanceDestinationHealth(state,invalid,after(100))).toEqual(state);
});
