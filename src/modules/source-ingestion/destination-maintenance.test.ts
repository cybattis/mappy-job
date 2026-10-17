import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { beforeAll,afterAll,beforeEach,expect,it,vi } from "vitest";
import { createDatabase } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { createFranceTravailReplay } from "../../test/france-travail-replay.js";
import { synchronizeFranceTravail } from "./synchronize-france-travail.js";
import { checkStoredDestinations } from "./destination-maintenance.js";
import { createCatalog } from "../catalog/read-catalog.js";
import { createServer } from "../../server/http/create-server.js";
import { withSourceLock } from "./source-lock.js";
import { purgeWithdrawnListings,refreshListingLifecycle } from "./listing-lifecycle.js";
let isolated:Awaited<ReturnType<typeof startIsolatedPostgis>>;
let database:ReturnType<typeof createDatabase>;let directory:string;let clock:Date;
const dependencies={resolve:vi.fn(async()=>["93.184.216.34"]),head:vi.fn(async()=>({status:200}))};
beforeAll(async()=>{isolated=await startIsolatedPostgis();database=createDatabase(isolated.connectionString);
  directory=await mkdtemp(join(tmpdir(),"destination-maintenance-"));
  await runMigrations(isolated.connectionString,directory,{create:isolated.createBackup,verify:isolated.verifyBackup});},60_000);
afterAll(async()=>{await database?.destroy();await isolated?.stop();if(directory)await rm(directory,{recursive:true,force:true})});
beforeEach(async()=>{
  await sql`truncate source_operation_state,source_sync_state,ingestion_run,job_listing,employment_opportunity cascade`.execute(database);
  await database.updateTable("source_registry").set({permission_status:"approved"}).execute();
  const replay=createFranceTravailReplay(1);
  await synchronizeFranceTravail({database,env:replay.env,fetch:replay.fetch,runId:"initial",destinationDependencies:{resolve:async()=>["93.184.216.34"],head:async()=>({status:200})}});
  clock=new Date(Date.now()-2*3_600_000-10_000);
  await database.updateTable("job_listing").set({last_observed_at:new Date(clock.getTime()-1_000)}).execute();
  await database.updateTable("application_destination").set({last_checked_at:new Date(clock.getTime()-1_000),
    last_attempted_at:new Date(clock.getTime()-1_000),next_check_at:clock}).execute();
  dependencies.resolve.mockClear();dependencies.head.mockReset().mockResolvedValue({status:200});
});
const run=()=>checkStoredDestinations(database,{sourceKey:"france-travail",dependencies,now:()=>clock});
const listing=()=>database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
it("checks daily without refreshing Source facts or the observation/reconciliation clocks",async()=>{
  const before=await listing();const sync=await database.selectFrom("source_sync_state").selectAll().execute();
  expect(await run()).toMatchObject({checked:1,valid:1});
  expect(await listing()).toEqual(before);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(sync);
  expect((await run()).checked).toBe(0);expect(dependencies.head).toHaveBeenCalledTimes(1);
});
it("suppresses immediately and requires two spaced successes without changing Source evidence",async()=>{
  const before=await listing();dependencies.head.mockResolvedValue({status:410});
  expect(await run()).toMatchObject({suppressed:1});
  expect(await listing()).toMatchObject({lifecycle:"suppressed",suppression_reason:"invalid-destination"});
  clock=new Date(clock.getTime()+3_600_000);dependencies.head.mockResolvedValue({status:200});
  expect(await run()).toMatchObject({suppressed:1});expect((await listing()).lifecycle).toBe("suppressed");
  clock=new Date(clock.getTime()+3_600_000);expect(await run()).toMatchObject({valid:1});
  const after=await listing();expect(after).toMatchObject({id:before.id,lifecycle:"available",last_observed_at:before.last_observed_at,original_values:before.original_values});
  expect(await createCatalog(database).applicationDestination(after.id)).not.toBeNull();
});
it("retains current successful evidence on transient failure but counts failures across a full day",async()=>{
  dependencies.head.mockResolvedValue({status:503});
  const before=await database.selectFrom("application_destination").selectAll().executeTakeFirstOrThrow();
  expect(await run()).toMatchObject({valid:1});
  expect((await database.selectFrom("application_destination").selectAll().executeTakeFirstOrThrow()).last_checked_at).toEqual(before.last_checked_at);
  clock=new Date(clock.getTime()+3_600_000);await run();
  clock=new Date(clock.getTime()+23*3_600_000);expect(await run()).toMatchObject({suppressed:1});
  expect(await listing()).toMatchObject({lifecycle:"suppressed",suppression_reason:"invalid-destination"});
});
it("does not clear local suppression or expose a listing invalidated after detail was loaded",async()=>{
  const row=await listing();const catalog=createCatalog(database);
  expect(await catalog.applicationDestination(row.id)).not.toBeNull();
  const server=await createServer({allowedOrigins:["http://127.0.0.1:3081"]},async()=>({overall:"ready",checkedAt:new Date().toISOString(),checks:[]}),catalog);
  try{
    const allowed=await server.inject({url:`/api/listings/${row.id}/apply`,headers:{host:"127.0.0.1:3081"}});
    expect(allowed.statusCode).toBe(303);expect(allowed.headers.location).toMatch(/^https:\/\/candidat\.francetravail\.fr\//);
    await database.updateTable("job_listing").set({lifecycle:"suppressed",suppression_reason:"private-owner-hold"}).execute();
    await run();expect(await listing()).toMatchObject({lifecycle:"suppressed",suppression_reason:"private-owner-hold"});
    const denied=await server.inject({url:`/api/listings/${row.id}/apply`,headers:{host:"127.0.0.1:3081"}});
    expect(denied.statusCode).toBe(404);expect(denied.headers.location).toBeUndefined();
    expect(denied.headers["cache-control"]).toBe("no-store");
  }finally{await server.close()}
});
it("revocation during a check prevents publication and blocked Source jobs do not block another Source",async()=>{
  const before=await listing();dependencies.head.mockImplementationOnce(async()=>{
    await database.updateTable("source_registry").set({permission_status:"revoked"}).where("source_key","=","france-travail").execute();
    return {status:200};
  });
  await expect(run()).rejects.toThrow("Application checks denied");expect(await listing()).toEqual(before);
  await withSourceLock(database,"france-travail",async()=>{
    await expect(run()).rejects.toThrow("Source busy");
    expect(await checkStoredDestinations(database,{sourceKey:"la-bonne-alternance",dependencies})).toMatchObject({checked:0});
  });
});
it("withdraws expired listings and purges only elapsed ninety-day tombstones",async()=>{
  const row=await listing();await database.updateTable("job_listing").set({expires_at:new Date(clock.getTime()-1)}).where("id","=",row.id).execute();
  expect(await refreshListingLifecycle(database,"france-travail",clock)).toMatchObject({withdrawn:1});
  expect(await purgeWithdrawnListings(database,new Date(clock.getTime()+90*86_400_000-1))).toBe(0);
  expect(await purgeWithdrawnListings(database,new Date(clock.getTime()+90*86_400_000))).toBe(1);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
});


it("cannot clear destination suppression by changing Source content or replaying rapid successes",async()=>{
  dependencies.head.mockResolvedValue({status:410});await run();
  const replay=createFranceTravailReplay(1);replay.records[0].intitule="Source changed its title";
  const synchronize=(runId:string)=>synchronizeFranceTravail({database,env:replay.env,fetch:replay.fetch,runId,
    destinationDependencies:{resolve:async()=>["93.184.216.34"],head:async()=>({status:200})}});
  await synchronize("changed-source-success");
  expect(await listing()).toMatchObject({lifecycle:"suppressed",suppression_reason:"invalid-destination",
    original_values:{title:"Source changed its title"}});
  await synchronize("rapid-source-success");
  expect((await listing()).lifecycle).toBe("suppressed");
  expect(await database.selectFrom("application_destination").select(["recovery_successes","check_status"]).executeTakeFirstOrThrow())
    .toEqual({recovery_successes:2,check_status:"pending"});
});

it.each(["expired-check","invalid-check","withdrawn","revoked","unsafe-url","hidden"] as const)("blocks a stale rendered Apply action after %s",async failure=>{
  const row=await listing();const catalog=createCatalog(database);
  expect(await catalog.applicationDestination(row.id)).not.toBeNull();
  if(failure==="expired-check")await database.updateTable("application_destination").set({last_checked_at:new Date(Date.now()-86_400_000)}).execute();
  if(failure==="invalid-check")await database.updateTable("application_destination").set({check_status:"invalid"}).execute();
  if(failure==="unsafe-url")await database.updateTable("application_destination").set({url:"https://candidat.francetravail.fr/unsafe?token=private"}).execute();
  if(failure==="withdrawn"){await database.updateTable("job_listing").set({expires_at:new Date(clock.getTime()-1)}).execute();await refreshListingLifecycle(database,"france-travail",clock);}
  if(failure==="revoked")await database.updateTable("source_registry").set({permission_status:"revoked"}).where("source_key","=","france-travail").execute();
  if(failure==="hidden")await database.insertInto("local_override").values({job_listing_id:row.id,opportunity_id:null,kind:"hide",value:null,
    reason:"Private owner decision",created_at:clock,cleared_at:null}).execute();
  expect(await catalog.applicationDestination(row.id)).toBeNull();
});
