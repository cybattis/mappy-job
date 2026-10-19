import { sql, type Kysely } from "kysely";

// Broad discovery needs small visibility/ranking facts, not Source JSON or text
// vectors. The known Source keys and canonical 512-character listing-ID limit
// bound the text payload in the first index. Mapped projection facets are small.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`
    create index listing_visible_search on job_listing(id)
      include(source_key,source_listing_id,last_observed_at,published_at,expires_at)
      where lifecycle='available' and suppression_reason is null
        and source_key in ('fixture','france-travail','la-bonne-alternance');
    create index opportunity_search on employment_opportunity(id)
      include(earliest_published_at,suppressed);
    create index search_card_facts on listing_search_projection(listing_id)
      include(work_location_mode,updated_at,source_text_complete,contract_group);
    create index destination_public_search on application_destination(job_listing_id)
      include(domain,url,last_checked_at)
      where check_status='valid' and suppressed_at is null
        and domain ~ '^[a-z0-9.-]+$' and domain like '%.%'
        and octet_length(domain)<=253 and octet_length(url)<=2048
        and url like 'https://' || domain || '/%'
        and url !~ '[[:space:]\\\\@?#]'
        and url !~* '(^|/)(\\.|%2e){1,2}(/|$)';
  `.execute(database);
}

export async function down(): Promise<never> {
  throw new Error("Forward-only migrations cannot be rolled back");
}
