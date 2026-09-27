# Aggregation compliance constraints

Research date: 2026-09-26

## Decision

Proceed with an outbound-only aggregator only if every Source passes a documented permission gate, every Job Listing retains visible Source/freshness attribution, stale and challenged content can be suppressed quickly, and tracking stays minimal. Public availability, `robots.txt`, or a link back does not grant extraction or republication rights. Outbound redirect reduces recruitment-data exposure but does not remove database, contract, privacy, misleading-listing, discrimination, ranking-transparency, or removal duties.

Launch blockers needing French/EU counsel are listed separately below. This note is product research, not legal advice.

Source-specific approval and licence findings already live in [01-approved-france-job-sources.md](./01-approved-france-job-sources.md). This note adds cross-Source legal and operating constraints rather than repeating that research.

## Established legal and official-guidance facts

### 1. Database extraction, content rights, contracts, and links

#### EU and French database rights

Directive 96/9/EC separates copyright in an original database structure from the sui generis right protecting substantial investment in obtaining, verifying, or presenting database contents. The maker may prevent extraction or re-utilisation of all or a substantial part; repeated and systematic extraction or re-utilisation of insubstantial parts is also prohibited when it conflicts with normal exploitation or unreasonably prejudices legitimate interests. A lawful user may extract or re-utilise insubstantial parts, but this is not permission for repeated harvesting. France implements these rules in Code de la propriete intellectuelle Articles L341-1 and L342-1 through L342-5. Sources: [Directive 96/9/EC, Articles 3, 7, 8, and 15](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31996L0009), [French Intellectual Property Code](https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006069414/).

The CJEU addressed a job-advertisement meta-search engine directly in `CV-Online Latvia`, C-762/19. Copying/indexing listings and exposing them through a separate search can be extraction and re-utilisation. Infringement under Article 7 requires assessing whether the conduct deprives the database maker of revenue intended to recoup substantial investment; the court also required a fair balance with the legitimate interests of users and competitors. This is a case-specific test, not a general job-search safe harbour. Source: [CJEU case C-762/19](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-762/19).

Database protection is not the only constraint. In `Ryanair`, C-30/14, the CJEU held that the Database Directive does not prevent a database owner whose database falls outside Directive copyright and sui generis protection from imposing contractual limits on third-party use, subject to national law. Therefore, a failed database-right claim does not make site scraping contractually permitted. Source: [CJEU case C-30/14](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-30/14).

Individual listing prose, logos, photographs, and selection/arrangement may carry separate copyright or trademark rights. An API/database licence must cover the fields and media actually displayed; permission to access an endpoint alone is insufficient.

#### Attribution and licensed public data

Licence Ouverte 2.0 permits copying, adaptation, extraction, redistribution, publication, and commercial exploitation, but requires attribution with at least producer/source and last-update date. Reuse must not mislead about content, source, or update date and must not imply official endorsement. Personal data remains subject to data-protection law. Source: [official Licence Ouverte 2.0 text](https://www.data.gouv.fr/pages/legal/licences/etalab-2.0).

A Source-specific licence can be stricter. France Travail uses a specific Job Listing database licence; La bonne alternance combines an Etalab declaration with service CGU. Their concrete refresh, display, attribution, no-resale, and retention limits are captured in [01-approved-france-job-sources.md](./01-approved-france-job-sources.md). Primary sources: [France Travail Job Listing licence](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi), [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr), [La bonne alternance CGU](https://api.apprentissage.beta.gouv.fr/fr/cgu).

#### Outbound links

`Svensson`, C-466/12, held that links to works already freely accessible with the rights holder's authorisation do not communicate those works to a new public. `GS Media`, C-160/15, added risk where a link points to content published without authorisation, especially for a profit-making linker expected to perform checks. Neither judgment grants extraction/republication rights or permission to bypass access controls. Product implication: link to the Source-supplied destination, never evade login/paywall controls, and remove destinations known to be unauthorised, deceptive, or compromised. Sources: [CJEU case C-466/12](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-466/12), [CJEU case C-160/15](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-160/15).

### 2. French Job Listing publication and discrimination rules

French Labour Code Article L5321-1 defines placement activity broadly as habitual services that connect employment offers and demand without the service becoming party to resulting employment relationships. Article L5321-2 prohibits discriminatory treatment in placement activity and discriminatory wording in Job Listings. A search aggregator may fit this functional definition even without in-product applications; exact classification and consequences need counsel. Sources: [Labour Code L5321-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903779), [Labour Code L5321-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903780).

Official French guidance summarises mandatory publication rules:

- Job Listings may not include discriminatory expressions; sex/family references are restricted, subject to narrow occupational exceptions. Sources: [Labour Code L5321-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903780), [Labour Code L1142-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006900801?idSecParent=LEGISCTA000006160705), [Service Public guidance](https://entreprendre.service-public.gouv.fr/vosdroits/F39133).
- Upper age limits/age ranges are restricted; false or misleading claims about availability, origin, nature/description, pay/benefits, or workplace are prohibited; French-language rules apply. Sources: [Labour Code L5331-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903793), [L5331-3](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903794), [L5331-4](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903796/).
- A published or distributed listing must carry its publication/distribution date. The publisher/distributor also receives employer identity information under Article L5332-2; this does not necessarily mean all identity fields must be displayed publicly. Sources: [Labour Code L5332-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903799), [L5332-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006903800).
- Penal Code Articles 225-1 through 225-4 prohibit discrimination, including conditioning employment on protected grounds. Official guidance lists protected grounds and direct/indirect discrimination. Sources: [Penal Code section](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006070719/LEGISCTA000006165298), [Service Public discrimination guidance](https://www.service-public.gouv.fr/particuliers/vosdroits/F1642).

Attribution to an upstream Source does not make stale, misleading, or discriminatory content harmless. Product implication: preserve Source text and evidence, but quarantine rather than amplify content that fails objective checks; never create filters, boosts, or inferred audience segments based on protected characteristics. Ranking tests should include indirect effects from location, age-coded terms, disability/accessibility, nationality/language, and gender-coded occupation labels.

### 3. Personal data in listings, logs, and analytics

GDPR applies whenever data relates to an identified or identifiable natural person. Job Listing contact names, direct email/phone, sole-trader details, a private/home workplace address, IP addresses, device identifiers, precise Job Seeker location, search/click histories, and support requests can be personal data. Public availability does not remove GDPR protection. Sources: [GDPR Articles 4 and 5](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679), [CNIL GDPR principles](https://www.cnil.fr/fr/comprendre-le-rgpd/les-six-grands-principes-du-rgpd).

Each processing purpose needs a lawful basis. For private operators relying on legitimate interests, CNIL requires a documented three-part assessment: legitimate purpose, necessity/no less intrusive means, and balancing against rights and reasonable expectations, with safeguards where needed. Legitimate interest is not a default. Source: [CNIL legitimate-interest guidance](https://www.cnil.fr/fr/les-bases-legales/interet-legitime).

CNIL says web scraping of personal data is not prohibited per se but needs case-by-case analysis and safeguards; other rules such as IP rights and terms can still prohibit it. Public data collection can create privacy, sensitive-data, and rights-exercise risks. Source: [CNIL web-scraping guidance](https://www.cnil.fr/fr/focus-interet-legitime-collecte-par-moissonnage).

When personal data comes from a Source rather than directly from the person, GDPR Article 14 generally requires notice containing controller, purpose/basis, categories, recipients, retention, rights, source, and transfer information, normally no later than one month and sooner on first communication/disclosure. Article 14 has limited exemptions, including impossibility or disproportionate effort with safeguards; it is not a blanket exemption for public web data. Sources: [GDPR Articles 12-14](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679), [CNIL transparency guidance](https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence).

GDPR Article 5 requires purpose limitation, minimisation, accuracy, storage limitation, integrity/confidentiality, and accountability. CNIL states retention is purpose-driven where no statute fixes a period: active data lasts only as long as needed, then is deleted, anonymised, or placed in justified restricted archives. Source: [CNIL retention guidance](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees).

No account and no in-product application materially narrow scope, but do not eliminate processing: server logs and outbound-click analytics still count when linkable to a person. Do not append raw search terms, precise location, or a stable Job Seeker ID to Source URLs. Use a restrictive `Referrer-Policy`; an outbound Source will still receive normal HTTP/network information under its own privacy role.

### 4. Cookies and audience measurement

French Data Protection Act Article 82 implements ePrivacy Article 5(3). Reading/writing terminal information generally requires prior consent unless strictly necessary for a communication or expressly requested service. Consent must be free, specific, informed, unambiguous, withdrawable as easily as given; refusal must be as easy as acceptance. Sources: [CNIL cookie law guidance](https://www.cnil.fr/fr/cookies-et-autres-traceurs/que-dit-la-loi), [ePrivacy Directive 2002/58/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32002L0058).

Some audience-measurement trackers may be exempt only when narrowly configured for the publisher's own audience measurement and anonymous statistics, without cross-context tracking, non-anonymous third-party transmission, or combination with other processing. CNIL recommends at most 13 months for such tracker lifetime and 25 months for collected audience information, with periodic review; these are not a universal retention allowance. Source: [CNIL audience-measurement guidance](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience).

MVP implication: prefer aggregate first-party server metrics without a client identifier. If non-essential analytics, advertising pixels, social widgets, or cross-site identifiers are introduced, block them before valid consent and retain proof of consent. A plain outbound link does not require a tracking cookie.

### 5. Correction, removal, and rights handling

GDPR gives applicable rights to rectification, erasure, restriction, notification to recipients, and objection under Articles 16-19 and 21. Rights are qualified, not automatic in every case. A controller normally must answer within one month under Article 12. CNIL says a site operator should support deletion, correction/anonymisation, and de-indexing as appropriate and take reasonable steps to notify downstream controllers when Article 17(2) applies. Sources: [GDPR](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679), [CNIL site-removal guidance](https://www.cnil.fr/fr/webmaster-ou-responsables-de-sites-comment-repondre-aux-demandes-de-suppression-de-donnees).

Separate channels are needed:

1. **Listing status/content report** from a Job Seeker, employer, or Source: closed destination, false details, scam, discriminatory text, wrong location, duplicate, or unsafe link.
2. **Data-subject request**: access, rectification, erasure, restriction, or objection concerning personal data.
3. **Rights-holder/Source notice**: database, copyright, trademark, attribution, or contract complaint.
4. **Authority/legal order**: route immediately to designated owner and preserve only evidence counsel requires.

Removing a listing from public results should not wait for final source correction when credible evidence shows it is closed, unsafe, discriminatory, or materially misleading. Keep minimal case evidence and an audit trail; do not retain the full listing/contact data indefinitely merely because a report existed.

### 6. Platform, ranking, publisher, and DSA obligations

French Consumer Code Article L111-7 defines an online-platform operator to include a service that uses computerised algorithms to rank or reference third-party content, goods, or services. Covered operators must provide fair, clear, transparent information on general terms for referencing/ranking/dereferencing and on contractual, capital, or remuneration relationships that influence ranking. Implementing rules in Articles D111-6 onward detail ranking disclosures. A map/list aggregator likely warrants this analysis even if free and outbound-only. Sources: [Consumer Code L111-7](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033219601), [Consumer Code regulatory section R111-1 through D111-19](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069565/LEGISCTA000032807114/).

All professional sites also need accessible legal identification and host/contact notices appropriate to entity form. Source: [Service Public professional-site guidance](https://entreprendre.service-public.gouv.fr/vosdroits/F37351).

DSA duties depend on service classification, not the word "platform" in product language:

- DSA Article 3 defines intermediary, hosting, online-platform, and online-search-engine services. A curated service ingesting only approved APIs may not fit the online-search-engine definition, which concerns searches of, in principle, all websites or all websites in a language. Listings selected and published by the operator may also fall outside hosting, which requires storing information provided by a service recipient at that recipient's request.
- If employers/Sources can submit listings for public dissemination, hosting/online-platform classification becomes much more plausible. Hosting providers face Article 16 notice-and-action duties; Article 17 statements of reasons and other platform duties may follow. Recommender-system transparency appears in Article 27; ad transparency in Article 26. Micro/small exemptions are provision-specific, not a total DSA exemption.
- Hosting liability protection in Article 6 concerns information stored at a recipient's request and requires expeditious action after relevant knowledge. It does not shield content the operator itself creates or editorially controls.

Sources: [Digital Services Act, Regulation 2022/2065](https://eur-lex.europa.eu/eli/reg/2022/2065/oj/eng), [European Commission DSA overview](https://digital-strategy.ec.europa.eu/en/policies/digital-services-act).

For current outbound-only MVP, publish a voluntary notice/report path and ranking explanation regardless of final DSA classification. Do not claim DSA safe-harbour status without counsel.

## MVP compliance contract

### Source approval gate

No adapter reaches production until a per-Source record contains:

- official channel and evidence that this product may ingest and display Job Listings;
- captured licence/CGU/API terms, version/effective date, governing law, and owner;
- allowed fields/media, transformations, caching/retention, commercial-use and onward-sharing rules;
- required attribution wording/logo, licence link, Source update date, and no-endorsement treatment;
- quotas, reconciliation/deletion mechanism, termination behavior, and credential/security rules;
- permitted application destination and deep-link/redirect rules;
- personal-data role, geographic hosting/transfer restrictions, and processor/subprocessor needs;
- written answer for any conflict between API documentation, licence, and account CGU.

`robots.txt`, public HTML, an undocumented JSON endpoint, or lack of technical blocking never satisfy this gate. No scraper fallback when an API fails.

### Listing record and display

Persist at minimum:

```text
source_id
source_listing_id
upstream_partner
source_listing_url
application_url
source_published_at
source_updated_at
fetched_at
last_seen_at
source_terms_version
source_attribution
source_raw_location
normalised_fields_and_transform_version
public_status
suppression_reason
```

Display Source, upstream partner where applicable, original publication/update date, local last-checked time, location precision, and direct outbound destination. Preserve every Source link when duplicate Job Listings form one Employment Opportunity. Label sponsored placement or remuneration effects. Publish plain-language default ranking factors and Source inclusion/dereferencing policy.

### Freshness and retention

- An Available Job Listing must be present in the most recent successful complete Source view, retain a valid permitted destination, and pass suppression checks. Never treat a partial or failed poll as proof of removal.
- Source deletion/withdrawal wins immediately. Reconcile on the strictest Source contract cadence; current France Travail and La bonne alternance rules are in [01-approved-france-job-sources.md](./01-approved-france-job-sources.md).
- Remove public listing bodies and personal contacts after disappearance unless a contract or documented legal claim requires a narrow archive. Prefer keeping only Source/listing IDs, timestamps, status, and non-personal operational metrics.
- Analytics history should become aggregate/anonymised quickly. Anonymisation must be irreversible, not replacement of an ID with another stable pseudonym.
- Retain complaint/rights evidence only for a documented purpose and period. Counsel should approve limitation-period archives and access controls.

### Privacy and analytics

- Keep MVP accountless; collect no CV, profile, alert, saved search, or application data.
- Document processing inventory and lawful basis for ingestion, search/security logs, support/removal requests, and aggregate click metrics.
- Complete a legitimate-interest assessment before reproducing listing contact personal data. Minimise contact fields in indexes, logs, deduplication features, and analytics.
- Publish Articles 13/14 privacy information, rights contact, recipients/vendors, retention criteria, transfer safeguards, and complaint route. Decide direct Article 14 notice/exemption with counsel.
- Use EU/adequate-region storage when Source terms require it; execute Article 28 processor agreements and assess third-country transfers.
- Avoid precise browser geolocation for MVP. Commune/postal input serves search without collecting device location.
- Set restrictive referrer behavior and never place sensitive search state or stable identifiers in outbound URLs.
- Start with no non-essential cookies. Add consent management only when a feature truly requires consent; do not load third-party maps, media, analytics, or social code before consent if they set/read non-essential identifiers.

### Safety, discrimination, correction, and removal

- Run deterministic checks for age/sex/family/disability/nationality/religion and other prohibited wording, false/stale availability signals, impossible dates, unsafe schemes/domains, and destination mismatches. Human-review uncertain cases; do not silently rewrite Source meaning.
- Offer `Report this listing` on every detail view. Accept reports without account creation; acknowledge, assign case ID, triage urgent scam/discrimination/privacy cases, and tell reporter outcome where lawful.
- Support Source-wide emergency suppression and per-listing tombstones so later ingestion cannot republish a challenged record before resolution.
- Propagate verified correction/removal across duplicate groups, search index, cache, sitemap, structured data, map tiles/markers, and downstream exports. Notify relevant Source and downstream recipient where contract or GDPR requires.
- Maintain appeal/reinstatement evidence for false-positive moderation. Do not expose complainant identity to employer/Source unless necessary and disclosed.
- Test ranking and deduplication for unequal exclusion, especially proxies from postcode/radius, contract type, language, education level, and occupation normalisation. Never infer protected traits or offer protected-trait filters.

## Issues requiring qualified counsel before launch

1. **Placement-service status:** Does this exact discovery/ranking/redirect design constitute `activite de placement` under Labour Code L5321-1, and what registration, neutrality, free-access, record, or other duties follow?
2. **Publisher liability:** What direct liability follows from selecting, transforming, ranking, deduplicating, and re-publishing Job Listings under Labour Code publication rules, copyright/trademark law, and French civil/penal law?
3. **Source contracts:** Approve final France Travail and La bonne alternance integration, resolve any CGU/licence conflict, and approve any ads, affiliate tracking, paid ranking, raw export, or commercial model before use.
4. **Consumer-platform classification:** Confirm L111-7/D111-6 applicability and approve ranking, Source inclusion, dereferencing, sponsorship, and contractual-relationship disclosures.
5. **DSA classification:** Determine whether curated API ingestion is an intermediary, online platform, or online search engine; reassess before employer/Source self-submission, comments, accounts, or user content.
6. **GDPR Article 14 and lawful basis:** Approve legitimate-interest assessments, whether direct notice is required for listing contacts, any disproportionate-effort exemption and safeguards, processor roles, transfers, and retention schedule.
7. **Content scope:** Confirm rights for full descriptions, logos, images, contact fields, geocoded workplace points, snippets, translations, and derived/deduplicated representations Source by Source.
8. **Removal evidence:** Approve notice validation, urgent suppression thresholds, counter-notice/appeal handling, legal-hold scope, and complaint-record retention.
9. **Algorithm/AI trigger:** Current deterministic search/deduplication should remain non-personalised. Before targeted Job Listing delivery or ML-based recruitment matching, assess AI Act Annex III employment-system classification and bias controls. Source: [EU AI Act, Regulation 2024/1689](https://eur-lex.europa.eu/eli/reg/2024/1689/oj/eng).
10. **Launch geography/entity:** Confirm French establishment, target-market, corporate form, host, insurance, and cross-border facts because they affect legal notices, regulator, governing law, and DSA/GDPR establishment analysis.

## Primary sources

- [Directive 96/9/EC on legal protection of databases](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31996L0009)
- [French Intellectual Property Code](https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006069414/)
- [CJEU C-762/19, CV-Online Latvia](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-762/19)
- [CJEU C-30/14, Ryanair](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-30/14)
- [CJEU C-466/12, Svensson](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-466/12)
- [CJEU C-160/15, GS Media](https://infocuria.curia.europa.eu/juris/liste.jsf?num=C-160/15)
- [Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2.0)
- [France Travail Job Listing database licence](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi)
- [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr)
- [La bonne alternance CGU](https://api.apprentissage.beta.gouv.fr/fr/cgu)
- [French official Job Listing publication guidance and linked Labour Code articles](https://entreprendre.service-public.gouv.fr/vosdroits/F39133)
- [French official workplace-discrimination guidance](https://www.service-public.gouv.fr/particuliers/vosdroits/F1642)
- [GDPR, Regulation 2016/679](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679)
- [CNIL GDPR principles](https://www.cnil.fr/fr/comprendre-le-rgpd/les-six-grands-principes-du-rgpd)
- [CNIL legitimate-interest guidance](https://www.cnil.fr/fr/les-bases-legales/interet-legitime)
- [CNIL web-scraping guidance](https://www.cnil.fr/fr/focus-interet-legitime-collecte-par-moissonnage)
- [CNIL transparency guidance](https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence)
- [CNIL retention guidance](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees)
- [CNIL site-removal guidance](https://www.cnil.fr/fr/webmaster-ou-responsables-de-sites-comment-repondre-aux-demandes-de-suppression-de-donnees)
- [ePrivacy Directive 2002/58/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32002L0058)
- [CNIL cookie law guidance](https://www.cnil.fr/fr/cookies-et-autres-traceurs/que-dit-la-loi)
- [CNIL audience-measurement exemption guidance](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience)
- [French Consumer Code](https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006069565/)
- [French professional-site legal notice guidance](https://entreprendre.service-public.gouv.fr/vosdroits/F37351)
- [Digital Services Act, Regulation 2022/2065](https://eur-lex.europa.eu/eli/reg/2022/2065/oj/eng)
- [European Commission DSA overview](https://digital-strategy.ec.europa.eu/en/policies/digital-services-act)
- [EU AI Act, Regulation 2024/1689](https://eur-lex.europa.eu/eli/reg/2024/1689/oj/eng)
