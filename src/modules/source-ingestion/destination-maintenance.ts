import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { evaluateSourcePermission, type SourceRegistryEntry } from "./permission.js";
import { checkDestination, destinationCheckConcurrency, type DestinationDependencies, type DestinationResult } from "./check-destination.js";
import { createStoredDestinationDependencies } from "./destination-cooldown.js";
import { franceTravailListingUrl, franceTravailPolicy } from "./france-travail-policy.js";
import { advanceDestinationHealth, destinationIsCurrent } from "./destination-health.js";
import { concurrentChecks } from "./concurrent-checks.js";
import { withSourceLock, type LiveSourceKey } from "./source-lock.js";
import { lockGrouping } from "../grouping/grouping.js";
import { listingObservationIsCurrent } from "./listing-lifecycle.js";

const fingerprint = (source: SourceRegistryEntry) => JSON.stringify([source.permission_status, source.allowed_operations,
  source.permitted_domains, source.cadence, source.retention_policy, source.attribution]);

/** Rechecks approved stored destinations only; Source retrieval/observation clocks never change. */
export async function checkStoredDestinations(database: Kysely<DatabaseSchema>, options: {
  sourceKey: LiveSourceKey; limit?:number; concurrency?:number; now?:()=>Date;
  dependencies?:DestinationDependencies; signal?:AbortSignal;
}): Promise<{checked:number;valid:number;suppressed:number;pending:number;skipped:number}> {
  const limit=options.limit??100;
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error("Invalid application check limit");
  const concurrency=destinationCheckConcurrency(options.concurrency);
  const now=options.now??(()=>new Date());
  return withSourceLock(database,options.sourceKey,async connection=>{
    const readSource=()=>connection.selectFrom("source_registry").selectAll().where("source_key","=",options.sourceKey).executeTakeFirst();
    const source=await readSource();
    if(!source||evaluateSourcePermission(source)!=="permitted")throw new Error("Application checks denied");
    const captured=fingerprint(source);
    const authorize=async()=>{
      options.signal?.throwIfAborted();const current=await readSource();
      if(!current||evaluateSourcePermission(current)!=="permitted"||fingerprint(current)!==captured)throw new Error("Application checks denied");
    };
    const owned=options.dependencies?undefined:createStoredDestinationDependencies(connection,options.sourceKey,{signal:options.signal,concurrency});
    const dependencies=options.dependencies??owned!;
    const guarded:DestinationDependencies={resolve:async hostname=>{await authorize();return dependencies.resolve(hostname)},
      head:async request=>{await authorize();return dependencies.head(request)}};
    const counts={checked:0,valid:0,suppressed:0,pending:0,skipped:0};
    try{
      const at=now();if(!Number.isFinite(at.getTime()))throw new Error("Invalid application check clock");
      const rows=await connection.selectFrom("application_destination as d").innerJoin("job_listing as j","j.id","d.job_listing_id")
        .selectAll("d").select(["j.source_listing_id","j.content_hash"])
        .where("j.source_key","=",options.sourceKey).where("j.original_values","is not",null)
        .where(eb=>eb.or([eb("j.expires_at","is",null),eb("j.expires_at",">",at)]))
        .where(eb=>eb.or([eb("d.next_check_at","is",null),eb("d.next_check_at","<=",at)]))
        .orderBy("d.next_check_at",eb=>eb.asc().nullsFirst()).orderBy("d.id").limit(limit).execute();
      const domains=source.permitted_domains.split(",").map(value=>value.trim());
      for await(const {row,result,checkedAt} of concurrentChecks(rows,concurrency,async row=>{
        options.signal?.throwIfAborted();let result:DestinationResult={status:"invalid",code:"unsafe-url"};
        if(domains.includes(row.domain)){
          if(options.sourceKey==="france-travail"){
            if(franceTravailListingUrl(row.url,row.source_listing_id))result=await checkDestination(row.url,franceTravailPolicy.applicationUrlRules![0],guarded);
          }else{
            // This exact Source-provided job path was admitted at ingest; redirects may not widen it.
            try{const url=new URL(row.url);const escaped=url.pathname.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
              result=await checkDestination(row.url,{hostname:row.domain,path:new RegExp(`^${escaped}$`)},guarded);
            }catch{result={status:"invalid",code:"unsafe-url"}}
          }
        }
        return {row,result,checkedAt:now()};
      })){
        await authorize();
        await connection.transaction().execute(async tx=>{
          await lockGrouping(tx);
          const listing=await tx.selectFrom("job_listing").selectAll().where("id","=",row.job_listing_id).forUpdate().executeTakeFirst();
          const current=await tx.selectFrom("application_destination").selectAll().where("id","=",row.id).forUpdate().executeTakeFirst();
          if(!listing||!current||listing.content_hash!==row.content_hash||current.url!==row.url||
            current.last_attempted_at?.getTime()!==row.last_attempted_at?.getTime()||listing.original_values===null){counts.skipped++;return}
          const state=advanceDestinationHealth(current,result,checkedAt);
          await tx.updateTable("application_destination").set(state).where("id","=",current.id).execute();
          const destinations=await tx.selectFrom("application_destination").selectAll().where("job_listing_id","=",listing.id).execute();
          const sync=await tx.selectFrom("source_sync_state").selectAll().where("source_key","=",options.sourceKey).executeTakeFirst();
          const unsafe=destinations.some(value=>value.suppressed_at!==null);
          const valid=destinations.length>0&&destinations.every(value=>destinationIsCurrent(value,checkedAt));
          const protectedSuppression=listing.suppression_reason!==null&&!["invalid-destination","destination-unchecked"].includes(listing.suppression_reason);
          const lifecycle=protectedSuppression?listing.lifecycle:unsafe?"suppressed":valid?
            listingObservationIsCurrent(options.sourceKey,listing,sync,checkedAt)?"available":"stale":"suppressed";
          const reason=protectedSuppression?listing.suppression_reason:unsafe?"invalid-destination":valid?null:"destination-unchecked";
          if(listing.lifecycle!==lifecycle||listing.suppression_reason!==reason){
            await tx.updateTable("job_listing").set({lifecycle,suppression_reason:reason}).where("id","=",listing.id).execute();
            await tx.insertInto("change_log").values({source_key:options.sourceKey,job_listing_id:listing.id,
              opportunity_id:null,run_id:null,origin:"system_rule",action:"destination-health-changed",created_at:checkedAt}).execute();
          }
          counts.checked++;if(unsafe)counts.suppressed++;else if(valid)counts.valid++;else counts.pending++;
        });
      }
      return counts;
    }finally{owned?.close()}
  });
}
