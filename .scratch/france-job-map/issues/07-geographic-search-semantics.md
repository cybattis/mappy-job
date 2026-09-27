# Define Geographic Search Semantics

Type: grilling
Status: resolved
Blocked by: 03

## Question

How should commune or postal-code input, radius, France-wide search, exact and approximate locations, region-only Job Listings, and fully remote results determine map and list inclusion?

## Comments

## Answer

MVP territory covers metropolitan France and Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte. Overseas collectivities remain out of scope until Source and geometry coverage receive separate validation.

A Search Anchor is either an explicit commune/postal-code pair backed by an INSEE commune code or a coordinate explicitly selected from map center through `Search this area`. Ambiguous postal codes require visible commune selection. Commune radius starts from official representative point; supported Paris, Lyon, and Marseille municipal arrondissements may act as anchors. Map-created anchors display `Map center` and never pretend to represent a commune.

Offer straight-line geodesic radii of 1, 2, 5, 10, 25, 50, and 100 km, with 10 km default. Source points, addresses, streets, and localities use their mapped point. Commune-level points may match radius but must appear as approximate. Postal-ambiguous, department-only, region-only, and unknown locations do not count as radius matches; keep them in a separate broad-location section. Show their approximate map markers only when the Job Seeker explicitly reveals broad-location results.

During France-wide search, include every matching Location Precision. Distinguish precise, commune, department, and region markers. Keep Fully Remote and unknown-location results in separate list sections.

Fully Remote Job Listings bypass radius and appear nationwide in a separate section when Work-Location Mode permits remote; do not map them without a meaningful workplace. Hybrid listings use their stated workplace and normal radius rules. Unspecified mode follows known location without implying on-site work.

Preserve exact location only when Source explicitly supplies workplace address or coordinates. Never infer workplace from employer headquarters or display more precision than Source evidence supports.
