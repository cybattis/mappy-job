# Define Search and Filter Semantics

Type: grilling
Status: resolved
Blocked by: 02

## Question

How should free-text search, Occupation Category, contract type, Work-Location Mode, publication date, and missing facet values combine so Job Seekers can predict result inclusion?

## Comments

## Answer

Free text searches title, description, employer name, ROME labels, and ROME appellations. Every meaningful query term must match somewhere across searchable fields. Exact title, phrase, and occupation matches rank higher, and result presentation explains which field matched.

Search is case-insensitive and accent-insensitive, normalizes punctuation, and applies French stemming while preserving original Source text for display. Typo handling offers a visible suggestion and never silently rewrites query. MVP has no quotation, exclusion, field-selector, or Boolean syntax.

Different facets combine with AND. Multiple selected values within one facet combine with OR. Free text and selected Occupation Categories combine with AND. An Occupation Category includes its ROME descendants. Suggestions may propose a category, but free text never silently activates one.

Contract groups are permanent, fixed-term, temporary, apprenticeship/professionalization, internship, independent/other, and unspecified. Preserve Source-native values under versioned mappings. Work-Location Mode uses on-site, hybrid, fully remote, and unspecified. `Unspecified` remains selectable for both facets and means no confident normalized classification.

Missing facet values survive when their facet is inactive. Selecting one or more concrete values excludes missing values; selecting `Unspecified` returns missing or unclassified values. Never infer missing values without explicit, versioned evidence.

Publication-date choices are 24 hours, 3 days, 7 days, 14 days, 30 days, and Any available date. Default is Any available date. Compare with Source publication time and display Source update time separately. Missing publication time survives only when publication-date facet is inactive.

Source is an optional filter between France Travail and La bonne alternance. Upstream Publisher remains detail metadata, not an MVP filter.

Free text may be empty when location, Occupation Category, or another filter constrains results. Completely unconstrained France-wide search is rejected with prompt for query, category, location, or filter.
