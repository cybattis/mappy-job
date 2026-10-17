import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import type { DestinationDependencies } from "../source-ingestion/check-destination.js";
import { evaluateSourcePermission } from "../source-ingestion/permission.js";
import { checkStoredDestinations } from "../source-ingestion/destination-maintenance.js";
import { refreshListingLifecycle,purgeWithdrawnListings } from "../source-ingestion/listing-lifecycle.js";
import { SOURCE_LOCKS } from "../source-ingestion/source-lock.js";

/** One bounded pass. Sources progress independently; fixture/sample jobs are never probed. */
export async function maintainListings(database:Kysely<DatabaseSchema>,options:{
  franceTravailEnabled:boolean;signal?:AbortSignal;dependencies?:DestinationDependencies;
}){
  const results=await Promise.all(Object.keys(SOURCE_LOCKS).map(async key=>{
    const sourceKey=key as keyof typeof SOURCE_LOCKS;
    try{
      options.signal?.throwIfAborted();await refreshListingLifecycle(database,sourceKey);
      if(sourceKey==="france-travail"&&!options.franceTravailEnabled)return {sourceKey,status:"paused" as const};
      const source=await database.selectFrom("source_registry").selectAll().where("source_key","=",sourceKey).executeTakeFirst();
      if(!source||evaluateSourcePermission(source)!=="permitted")return {sourceKey,status:"not-approved" as const};
      const counts=await checkStoredDestinations(database,{sourceKey,signal:options.signal,dependencies:options.dependencies});
      return {sourceKey,status:"completed" as const,counts};
    }catch(error){return {sourceKey,status:error instanceof Error&&error.message==="Source busy"?"busy" as const:"unavailable" as const}}
  }));
  const purged=await purgeWithdrawnListings(database);
  return {sources:results,purged};
}
