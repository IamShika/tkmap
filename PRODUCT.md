# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Students and new visitors of the school, mostly on their phone while standing on campus. They need to find a room or a building and get directions right now, often not knowing which building or floor they are in. Planning from a computer or tablet at home is a secondary use.

## Product Purpose
THK MAP is a GPS-based campus navigation web map (MapLibre GL JS). It lets a person search a room or building, see it on a satellite map, and be guided there, including up and down stairs or lifts between the Ground floor (G) and floors 1 to 6. Success: a first-time visitor reaches the right room without asking anyone.

## Positioning
Google Maps does not know the school's rooms, floors, stairs, lifts or what the corridors look like. THK MAP combines indoor floors, room search, 360 street-view photos and walkway-based routing for this one campus.

## Operating Context
- Used outdoors and indoors on a phone, with GPS that drifts and cannot tell which floor the person is on; the floor is chosen by the person with the floor pill.
- Data is edited by the school team with built-in dev tools (pins, places, walkways, stairs/lifts, buildings) served by a small Flask dev server, then published as static files.
- Floors are numbered G, 1, 2, 3, 4, 5, 6 (levels: G = 0). Buildings and outdoor walkways live on G; rooms live on floors 1 and up.

## Capabilities and Constraints
- Must keep working as a static site (GitHub Pages): no server at runtime; `/get_*` endpoints fall back to `data/*.json`.
- Phone first; tablet and desktop must also work.
- Thai first, English second (translations.json: th, t-th, en).
- Routing: walkway graph (nav-core.js) with stairs and lift links; a lift-only (accessible) mode exists.
- Open decision: automatic detection of which building the GPS position is in (to infer the floor context).

## Brand Commitments
Name: THK MAP (title in the app: "Project Absolute TK Map"). Existing UI follows a Google-Maps-like pattern (search pill, category chips, bottom bar, floor pill) with coloured icon chips; keep this familiarity unless the user decides otherwise.

## Evidence on Hand
Real campus data in `data/` (pins, places, navgraph, buildings). No testimonials, usage numbers or press; do not fabricate any. 360 photos live in `images/streetview/` (not in the delivered zips).

## Product Principles
1. Get a lost person moving in seconds: search, pick, go.
2. Never show a route that cannot be walked; say clearly when it is approximate.
3. The person's floor and building matter as much as their GPS dot.
4. Thai labels are the primary text, never an afterthought.
5. Works for a first-time visitor with no instructions.

## Accessibility & Inclusion
Lift-only routing for people who cannot use stairs; readable Thai type at phone sizes; large touch targets on phone.
