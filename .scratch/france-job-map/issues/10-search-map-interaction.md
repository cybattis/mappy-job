# Validate Search and Map Interaction

Type: prototype
Status: resolved
Blocked by: 06, 07, 09

## Question

Which desktop and mobile interaction model best communicates search state, filters, grouped Employment Opportunities, Possible Duplicates and manual review, map movement, result selection, location precision, and fully remote results?

## Comments

- Throwaway UI prototype: [`../prototypes/search-map-prototype.html`](../prototypes/search-map-prototype.html). Three structural variants use `?variant=A`, `B`, or `C`; local review command: `python3 -m http.server 4173 --directory .scratch/france-job-map/prototypes`.
- Human selected Variant A, Atlas split, as primary layout.

## Answer

Use Variant A, Atlas split, as primary interaction model. Desktop places ranked result list beside sticky synchronized map. Mobile defaults to list and uses sticky `List | Map` switch while preserving query, filters, viewport, and selected Employment Opportunity.

Panning or zooming does not mutate search automatically. Show `Search this area` after map movement; retain existing results until explicit activation. Activation makes visible map center an explicit coordinate Search Anchor, retains selected radius, and labels it `Map center` rather than a commune. Selecting card focuses marker and opens summary. Selecting marker scrolls to and highlights card. Selection survives filter sheets and mobile view changes.

Show active filters as chips. Full filters open in desktop side sheet and mobile bottom sheet, apply explicitly, and provide `Clear all`.

Keep Possible Duplicate review outside normal results behind utility link with pending count. Review drawer compares listings, grouping evidence, and provenance side by side and requires reason for `Merge` or `Keep separate`.

Cluster dense markers by viewport and zoom. Cluster activation zooms inward; coincident points fan out without inventing distinct coordinates.

Load 50 ranked Employment Opportunities initially, then `Load 50 more`. List, map, and counts state which loaded set they represent; no endless scroll.

Fully Remote section starts open when remote mode is allowed. `Location too broad for radius` starts collapsed with count and precision explanation. Expanding broad section reveals listings and optional broad-location markers.

Prototype is primary visual source linked above. Repository has no base commit, so artifact remains tracker-local rather than captured on throwaway branch. Production implementation must rewrite selected behavior rather than promote prototype code.
