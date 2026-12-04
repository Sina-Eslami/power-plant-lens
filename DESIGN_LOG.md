# Design log

One entry per design decision. Each states the **task(s)** it serves (T1–T5, see the task analysis in `README.md`), the **data / attribute types** involved, the **theory** behind it, and the **alternatives** considered, including what we tried and changed. This log is the basis for the "visualization and interaction design" section of the report.

Abbreviations: Q = quantitative, O = ordinal, C = categorical, S = spatial (geographic position). Munzner = *Visualization Analysis and Design* (2014).

---

## Shared foundations

### D1. One fuel → colour mapping, 8 groups, Okabe–Ito, defined once
- **Decision:** 8 fuel groups (Coal [+ Petcoke], Oil, Gas, Nuclear, Hydro, Wind, Solar, Other renewables [Biomass, Geothermal, Wave and Tidal, Waste]), each one Okabe–Ito colour. Plants with no real fuel (Storage, Cogeneration, Other: 219 plants, 0.6%) are "Unclassified" in neutral grey. Defined once in `src/design/tokens.js` and used by every view.
- **Tasks:** T1, T3 (distinguish fossil from renewable at a glance), T4 (same colours in plant and country comparisons).
- **Data:** `primary_fuel` (C, 15 values) → fuel group (C, 8).
- **Theory:** hue is the most effective channel for categorical data (Munzner's channel ranking), but discriminability drops beyond about 6–8 hues, so the 15 raw values are aggregated. Okabe & Ito (2008) stay distinguishable under the common colour-vision deficiencies. Semantic assignment: fossil = black / vermillion / orange (dark and warm), nuclear = its own reddish purple, renewables = blues, green and yellow. The fossil/renewable split is also stated in words in the legend (grouped rows), so it doesn't depend on colour alone.
- **Why these 8:** they match OWID's electricity-mix categories exactly (coal, oil, gas, nuclear, hydro, wind, solar, other renewables), so plant-level and national views use the same categories and colours (needed for M3).
- **Alternatives:** (a) 9 coloured groups with "Other / storage" as a 9th hue (our first version): rejected, because it exceeds the 8-hue budget, and storage is not a fuel. (b) Separate Waste as fossil: rejected by team decision (Waste counts as renewable); the caveat is documented in `fuel.js`. (c) Petcoke as its own group: 12 plants, too few to spend a hue on.

### D2. Single accent colour for selection, colour otherwise reserved for data
- **Decision:** one indigo accent marks everything the user has *selected*: the advised country, comparison countries, basket plants, focus rings. UI chrome is warm grey.
- **Tasks:** all (selection state must be unambiguous across linked views).
- **Theory:** colour as a scarce resource; pop-out of a single distinct hue for the selected items (pre-attentive processing). Indigo is not an Okabe–Ito colour, so "selected" is never read as a fuel.
- **Alternatives:** highlight selection with a fuel-independent fill (e.g. yellow): rejected, because it collides with solar.

### D3. Shared state as the only link between views
- **Decision:** one store (`state/selection.jsx`) holds the main country, comparison set, hovered country, hovered plant, brushed plants, phase-out basket and fuel filter. Views read and write only this store. The main country and comparison set are kept in the URL (`#NLD;compare=DEU,BEL`).
- **Tasks:** T2, T4 (linked comparison), T3 (filter once, applies everywhere).
- **Theory:** coordinated multiple views with linked highlighting (Roberts 2007; Munzner ch. 12). A single source of truth means two views can never disagree. The URL makes a selection shareable and reloadable, which supports T2 presentation.
- **Alternatives:** views passing events to each other directly: rejected, because the number of connections grows quadratically with the number of views.

### D4. Reference year 2017 for plant-level generation
- **Decision:** generation, capacity factor and plant age use 2017. OWID trends are shown from 2000.
- **Tasks:** T2, T4, T5.
- **Data:** 2017 reported generation is missing for 72.81% of plants; with WRI estimates as fallback, for 4.41%. No other year comes close.
- **Alternatives:** the latest year (2019): far more missing values. Mixing years per plant: rejected, because it is not comparable.

### D5. Reported vs. estimated generation kept separate, with provenance
- **Decision:** the pipeline stores `generation_gwh_2017` and `estimated_generation_gwh_2017` separately. The UI uses the reported value when it exists, otherwise the estimate, and always shows a **Reported** (solid outline) or **Estimated** (dashed outline, italic) badge.
- **Tasks:** T2, T4, T5.
- **Data:** generation (Q) + provenance (C, 2 values). 9,500 plants reported, 23,897 estimated only, 1,539 neither.
- **Theory:** communicating uncertainty: a dashed line is a common, colour-free cue for "less certain". The badge is details-on-demand, so it doesn't clutter the overview.
- **Alternatives:** always using the estimate (complete but hides modelling); colour-coding provenance: rejected, because colour is reserved for fuel.

### D6. Unknown commissioning year: hollow markers, never age 0, never dropped
- **Decision:** filled disc = commissioning year known; hollow ring = unknown. Unknown-age plants count in every total. The legend states the share of capacity with unknown age as a confidence indicator.
- **Tasks:** T1 (aging fleet), T2.
- **Data:** commissioning year (O/Q); missing for 50.06% of plants.
- **Theory:** fill vs. no fill is a separable channel from hue (fuel) and size (capacity), so it adds the missingness without interfering (Munzner: separability). It follows Rule 3 of the task analysis.
- **Alternatives:** grey for unknown: rejected, because it destroys the fuel hue. Dropping unknown plants: rejected (Rule 3). Imputing a year: rejected, because it fabricates data.
- **Changed:** the minimum circle radius was raised from 1.75 px to 2.5 px because a hollow ring smaller than that is indistinguishable from a filled dot. As a result, plants below about 180 MW (previously about 90 MW) are drawn at the minimum size; the size legend says so.

### D7. Capacity factor outside [0, 1]: flagged, not clipped
- **Decision:** capacity factor = generation / (capacity × 8.76). The 200 plants with values outside [0, 1] get a warning badge ("outside 0–100%") and a note; the value is shown as recorded.
- **Tasks:** T4, T2.
- **Data:** 198 of the 200 are reported values; 160 are negative (net consumption, e.g. pumped storage, or reporting errors); 146 are in the USA.
- **Theory:** data provenance and honesty: clipping would hide a data problem from the advisor. The only status colour (dark orange on light background, 7:1 contrast) is used for this alone, together with a ⚠ symbol so it doesn't rely on colour.
- **Alternatives:** clipping to [0, 1], or hiding the value.

---

## M1: Globe and country plant view

### D8. Globe: orthographic projection, used for overview and selection only
- **Decision:** an orthographic, draggable globe for the world overview. Plants are not drawn on it.
- **Tasks:** T3 (scout global → regional, locate), T1 (overview), T4 (pick comparison countries).
- **Theory:** overview first (Shneiderman 1996). The globe is a familiar navigation device with no global area distortion of the kind a world Mercator has. Orthographic distorts at the limb, so precise reading happens in the equal-area country view instead.
- **Alternatives:** a flat world map (Equal Earth): shows everything at once but feels less natural to navigate and puts the selected country at the edge. It could be added as a toggle. Plants on the globe: about 35,000 points overplot at world scale. The README's suggestion of aggregated glyphs is future work.

### D9. Globe fill: fossil share of electricity, 5-class single-hue sequential ramp
- **Decision:** country fill = OWID `fossil_fuels_electricity_share_pct` in 5 classes (0–20, …, 80–100%) of a low-chroma warm-grey ramp, light = low. Year slider 2000–2024, defaulting to 2017. Countries with no value are near-white **and** hatched.
- **Tasks:** T1 (where is the grid fossil-dependent?), T3 (where to look first).
- **Data:** fossil share (Q, 0–100) per country (C/S) per year (O).
- **Theory:** a sequential attribute → luminance (Munzner: magnitude channels for ordered data; hue is for categories). Single hue, so the order reads unambiguously. Low saturation keeps it from being confused with the fuel hues (D1) or the accent (D2). Classed rather than continuous, because readers match a shade to a legend reliably for only about 5–7 classes (Brewer). Equal 20-point classes give round numbers an official can quote. Hatching adds a second channel so "no data" isn't read as "0%".
- **Alternatives:** a continuous ramp (harder to read off); quantile classes (unequal ranges are hard to explain to a ministry); fossil *capacity* share from WRI (incomplete coverage of about 72%, whereas OWID covers generation completely); an Okabe–Ito or multi-hue ramp (collides with the fuel colours).
- **Changed:** the first version filled the selected country with the accent. Now that the fill carries data, selection is shown with outlines (D10).

### D10. Selection on the globe by outline: solid = advised, dashed = comparison
- **Decision:** the main country gets a thick solid accent outline; comparison countries a thinner dashed accent outline; hover a thin ink outline. All have a white halo. The same solid/dashed language is used for the chips in the comparison bar.
- **Tasks:** T4 (comparison set), T1.
- **Theory:** the fill channel is taken by data, so selection uses a different, separable channel (outline). The halo guarantees contrast against any fill class. Thickness and solid vs. dashed show the hierarchy between advised and comparison countries.
- **Alternatives:** an accent fill (hides the data value); a separate highlight colour per comparison country (spends hues).

### D11. Comparison set: shift-click on the globe, "+ compare" / Shift+Enter in search, chips
- **Decision:** a modifier-click adds or removes a comparison country, so a plain click still means "advise this country". Search offers the same through "+ compare" (mouse) and Shift+Enter (keyboard). The chip bar lists the set and allows removal; hovering a chip outlines the country on the globe.
- **Tasks:** T4.
- **Theory:** the main country and the comparison set are separate state (D3), so building a comparison never changes the advised country. The chips make otherwise invisible state visible and editable (recognition rather than recall).
- **Alternatives:** a "compare mode" toggle (an extra mode to remember); checkboxes on the globe (impossible).

### D12. Country plant map: equal-area projection, insets for detached areas
- **Decision:** an azimuthal equal-area projection centred on each part of the country. Detached areas with plants (e.g. Alaska, Réunion) get their own fitted inset box.
- **Tasks:** T3 (where are the clusters?), T1 (regional heterogeneity).
- **Data:** plant location (S).
- **Theory:** equal-area preserves density, so clusters aren't inflated at high latitudes as in Web Mercator. Insets avoid the "tiny mainland" problem and follow cartographic convention.
- **Alternatives:** Web Mercator tiles (distorts density); one box for the whole country (France fits Guiana and Réunion but its mainland becomes tiny).

### D13. Plant marks: circle area = capacity, hue = fuel, large first
- **Decision:** `d3.scaleSqrt` with one global domain (0–22,500 MW), so a circle means the same MW in every country. Large plants are drawn first, so small ones are never hidden.
- **Tasks:** T1 (concentration in a few massive plants), T3.
- **Data:** capacity (Q), fuel group (C).
- **Theory:** area ∝ value (perceived size follows area, not radius). Size is less accurate than position (Cleveland & McGill), which is acceptable for an overview; exact values come on demand (tooltip) and in the M2 scatter plot. A global domain keeps plant sizes comparable across countries.
- **Alternatives:** radius ∝ value (exaggerates large plants); a per-country domain (sizes not comparable).

### D14. Semantic zoom; canvas rendering
- **Decision:** zooming separates plants (positions scale) but keeps circle sizes constant. Plants are drawn on `<canvas>` with a quadtree for hit-testing.
- **Tasks:** T3 (multi-scale scouting).
- **Theory:** zoom and filter (Shneiderman). Constant marks reduce overplotting as the user zooms in, and the size legend stays valid. Canvas keeps 9,833 US plants at 1.4 ms per zoom frame on average (max 5 ms, measured), so interaction stays fluid.
- **Alternatives:** geometric zoom (circles grow and keep overlapping); SVG (about 10,000 DOM nodes per frame, which stutters).

### D15. Layer toggles + click-to-filter legend, one shared filter
- **Decision:** a segmented control (Fossil + renewables / Fossil only / Renewables only) and clickable legend rows both edit the same `hiddenFuels` state. The control shows which preset is active, or "Custom fuel filter · show all".
- **Tasks:** T3 (spatial co-occurrence of fossil clusters and renewables "without visual interference"), T1.
- **Theory:** dynamic filtering / dynamic queries (Shneiderman; Ahlberg). The legend doubles as the control, keeping the encoding and its filter in one place. One state means the two controls, and later plant views, can never disagree. Hidden plants are also excluded from hover and keyboard stepping.
- **Alternatives:** two independent filters (could contradict each other); dimming instead of hiding (for co-location the README asks for isolation; dimming is used for brushing instead, M2).

### D16. Details on demand: plant tooltip with provenance and quality badges
- **Decision:** hover (or keyboard step N/P) shows name, fuel (+ raw fuel and secondary fuels), capacity, commissioning year with age in 2017, owner, 2017 generation with a Reported/Estimated badge, and capacity factor with a warning badge when out of range. Missing values read "unknown" or "no data".
- **Tasks:** T2, T4 (plant triage), T1.
- **Theory:** details on demand (Shneiderman). Secondary fuels support the T2 question of fuel switching.

### D17. Phase-out basket: click a plant to add or remove it
- **Decision:** clicking a plant (or Enter on a stepped plant) toggles it in the shared basket. Basket plants get a thick accent ring with a white halo; a summary line shows the count and MW. The basket persists across country changes.
- **Tasks:** T2 (human-in-the-loop shortlisting; no automated ranking, as the task analysis requires).
- **Theory:** selection is the core interaction for building a subset. The accent ring is the strongest mark, reserved for "selected" (D2), distinct from the ink hover ring. Keeping the basket in shared state lets the M4 summary and the M2 scatter plot use the same selection.
- **Alternatives:** a checkbox list (no spatial context); a separate "add" button in the tooltip (tooltips can't receive the pointer without hiding the map).

### D18. Country header: plant-level and national fossil indicators side by side
- **Decision:** the header shows plant count, capacity, the fossil share of **capacity** (WRI) and the fossil share of **electricity** in 2017 (OWID).
- **Tasks:** T1.
- **Theory:** juxtaposition of two complementary indicators: capacity share describes lock-in in infrastructure, generation share describes actual use. Their difference is informative in itself (e.g. NLD: 84% of capacity, 82% of electricity).

---

## M2: Plant comparison (scatter plot + table)

### D19. Scatter plot of commissioning year × capacity (log)
- **Decision:** one point per plant of the advised country. x = commissioning year, y = capacity on a log scale (axis labelled "Capacity (MW, log scale)"), colour = the shared fuel mapping. All points have the same size.
- **Tasks:** T4 (plant triage: compare age and size across plants), T1 (aging fleet, concentration in a few large plants), T2 (find candidates).
- **Data:** year (Q/O), capacity (Q, 1–22,500 MW), fuel group (C).
- **Theory:** position on a common scale is the most accurate channel for both quantities (Cleveland & McGill; Munzner's ranking), and a scatter plot shows their *joint* distribution: clusters (e.g. Germany's many 10–100 MW gas and biomass plants built since 1990) and outliers (BoA 2, a 2,100 MW coal plant from 2012) pop out. Log y because capacity spans more than four orders of magnitude; on a linear axis everything below about 500 MW collapses onto the axis. Constant point size: position already encodes capacity, and a second size channel would only increase overplotting. A dashed line marks the 2017 reference year that ages are measured to.
- **Alternatives:** *parallel coordinates* (handle more attributes, but are hard to read with 10,000 lines, hide the 2D year × size relationship, and are harder to explain to a ministry; a candidate later for the short basket list); *table only* (exact values but no overview of the distribution; added as a complement, D22); *bubble chart sized by capacity factor* (overplotting); *age instead of year on x* (plants commissioned after 2017 would get negative ages; the year is the raw attribute).

### D20. Unknown commissioning year: separate labelled strip
- **Decision:** the 50% of plants without a year are placed in a strip to the right of the x-axis, separated by a gap and a tinted background and labelled "Year unknown". Their x-position is a deterministic jitter (from the plant id), so the strip doesn't flicker. They use hollow markers, as on the map.
- **Tasks:** T1, T4. Rule 3 of the task analysis.
- **Theory:** missing data must remain visible but must not be read as a value. A separated region is the standard way to show missing values in a scatter plot. The strip still shares the y-axis, so unknown-age plants can be compared by capacity and brushed. Example: Germany's 735 small solar parks without a year.
- **Alternatives:** dropping them (hides half the data); placing them at year 0 or at the axis origin (reads as "very old").

### D21. 2D brush linked both ways with the map
- **Decision:** dragging in the scatter plot writes the shared `brushed` set. The map and its insets dim every other plant (focus + context). In the other direction, plants added to the basket on the map get accent rings in the scatter plot, and hovering a plant in either view draws an ink ring in both. Clicking without dragging toggles the plant in the basket. "Add all to basket" adds the brushed set.
- **Tasks:** T3 (where are the old, large plants?), T2 (shortlist a group at once), T4.
- **Theory:** brushing and linking (Becker & Cleveland 1987) across coordinated views. Dimming rather than hiding keeps the spatial context. The scatter plot and the map are placed side by side (juxtaposition) so both are visible during brushing; the globe column was shrunk to make room.
- **Alternatives:** a brush on the map (lasso). A spatial brush is less useful here than selecting on attributes, and pan/zoom already uses the drag gesture.

### D22. Sortable detail table as complement
- **Decision:** below the plot, a table of the brushed plants (or all visible plants), sortable by name, fuel, MW, age in 2017 and capacity factor, with a basket checkbox. Unknown values always sort last. "E" marks capacity factors based on WRI estimates; ⚠ marks impossible values.
- **Tasks:** T4 (exact ranking on one attribute), T2.
- **Theory:** tables support *lookup* and *exact ranking* tasks that a plot does not (Munzner: tables for precise values). Sorting unknowns last avoids presenting them as "smallest". The table is also the keyboard and screen-reader route to the same plants.

### D23. Optional colour by capacity factor (2017)
- **Decision:** a toggle replaces fuel colour with capacity factor on a sequential *cividis* scale (0–100%). Estimated values are drawn as squares and reported values as circles; impossible values as ×; plants without generation data as a grey ring.
- **Tasks:** T4 ("utilization rate"), T2 (low-utilization candidates).
- **Theory:** a sequential quantity → a sequential, perceptually ordered ramp; cividis is designed to read the same under colour-vision deficiency. Provenance uses *shape*, which is separable from colour. Impossible values use a mark outside the scale so they can't be read as 0% or 100%. It is a toggle rather than a second plot to keep one consistent view, and fuel colouring stays the default for consistency with the other views.

---

## M3: Country comparison

### D24. Small multiples of 100% stacked bars, fossil first, common scale
- **Decision:** one row per country (advised country first, with an accent marker; then the comparison set). Each row is a 100% stacked horizontal bar of the electricity mix in the 8 shared fuel categories and colours, with coal, oil and gas left-aligned. All rows use the same 0–100% scale. The fossil total is written next to each name. A toggle switches between 2017 (reference) and 2024 (latest).
- **Tasks:** T4 (cross-country benchmarking), T1 (fossil dependency).
- **Data:** OWID shares (Q, part-to-whole) per country (C).
- **Theory:** part-to-whole → a stacked bar normalised to 100%. In a stacked bar only the first segment has a common baseline (Cleveland & McGill: aligned position beats unaligned length), so the fossil segments come first; the total fossil share is then compared by aligned position, and the textual total removes any doubt. Small multiples (Tufte) with one shared scale make rows directly comparable. Juxtaposition rather than animation, because a viewer compares side by side much better than across a transition (Munzner: juxtapose vs. animate).
- **Alternatives:** pie charts per country (angle and area are poor channels, and pies are hard to compare across rows); grouped bars (8 bars × n countries is cluttered and loses the part-to-whole message); a world map coloured by mix (no part-to-whole comparison).

### D25. Carbon intensity as a separate, aligned bar column
- **Decision:** carbon intensity of electricity (gCO₂e/kWh) is shown as a bar in its own column, aligned with each row, on its own common scale starting at 0.
- **Tasks:** T1 (lock-in with high grid carbon intensity), T4.
- **Theory:** a different unit must not share the axis of the shares, so it is juxtaposed rather than stacked. A bar from zero is appropriate because the quantity is a ratio. The value is printed as a label.
- **Alternatives:** a dot plot (equally valid; bars read better for few rows); encoding it as colour on the mix bar (colour is already used for fuel).

### D26. Small-multiple line charts of fossil share, shared y-axis
- **Decision:** one line chart per country, 2000–2024, all on the same y-axis (0–100%). A dashed vertical line and a dot mark the year shown in the bars. The advised country's line is in the accent colour. The caption shows first → last values.
- **Tasks:** T1 (transition momentum), T4.
- **Theory:** a temporal trend → line (position over time). A shared y-axis lets both levels and slopes be compared across panels (Tufte: small multiples). Separate panels rather than one chart with many lines avoids spaghetti and the need for a colour per country.
- **Alternatives:** one chart with one line per country (needs a hue per country and clashes with the fuel palette); slope charts 2000 → 2024 (hide the path, e.g. a reversal).

### D27. Hover linking between comparison rows and the globe
- **Decision:** hovering a row or a trend panel writes `hovered`, so the globe outlines that country. Hovering a country on the globe highlights its row and panel.
- **Tasks:** T4, T3 (where is this peer?).
- **Theory:** linked highlighting across views gives the abstract chart a geographic reference without labels on the globe.

---

## Layout: one screen, no scrolling

### D28. Fixed three-column layout with an analysis panel in tabs
- **Decision:** the dashboard is exactly one viewport high (from about 1100 × 620 px up; tested at 1800 × 930 and 1280 × 720). Columns: globe (overview, select countries) | country plant map (always visible) | analysis panel with tabs **Plants** (scatter + table), **Countries** (comparison) and **Phase-out plan**. Only long lists (plant table, basket list) scroll inside their own box. Smaller screens fall back to one scrolling column.
- **Tasks:** all. The README's two modes (exploration and presentation) both happen in a screen-share, so the whole state must be visible without scrolling.
- **Theory:** Shneiderman's overview + detail: the two spatial views (overview globe, detailed map) stay juxtaposed, and every tab view is linked to them (brush → map, row hover → globe, basket ↔ map), so no link ever points to something off-screen. Views for different workflow steps share one panel. That is a deliberate trade of juxtaposition for size, because juxtaposing all six views would shrink every chart below a readable size (Munzner: multiple views can be juxtaposed or *switched*).
- **Alternatives:** a long scrolling page (our M1–M3 layout: linked views often off-screen during brushing, and rejected by the team for screen-sharing); all views juxtaposed at small size (unreadable at 1280 × 720); separate pages (lose linking).
- **Changed:** M2 originally placed the scatter plot below the globe and the comparison view below everything. On a laptop the map and scatter plot were not both visible during brushing.
- **Compact rules:** on laptop sizes the side columns narrow, the fuel legend keeps only the share column, and help lines whose content is repeated elsewhere are hidden (the map help is in its accessible label and in the README; the coverage figure stays as a header stat).

---

## M4: Phase-out plan and system balance

### D29. Live impact readout of the basket
- **Decision:** four figures update as plants are added: capacity retired (MW, and the share of national fossil capacity); 2017 generation affected, split into **Reported** and **Estimated** with the same badges as the tooltip; share of national fossil generation (OWID coal + oil + gas TWh); and share of national demand. Plants without 2017 data, with impossible capacity factors, or non-fossil plants in the basket are listed in a note instead of being silently dropped or mixed in.
- **Tasks:** T2 (Query: Summarize, "live impact readout"), T5.
- **Theory:** derived aggregates on demand. Big numbers suit a few key quantities a ministry will quote. Provenance (Rule 4) stays visible in the aggregate, not only per plant.
- **Not done (team decision):** `estimated_co2_offset_mt`, which needs emission factors per fuel that are not in our data.
- **Alternatives:** an automatic ranking or "optimal" basket. Rejected by the task analysis: the advisor's judgement (grid stability, politics) must decide.

### D30. Remaining capacity by fuel: bar = remaining, dashed accent outline = retired
- **Decision:** one bar per fuel group on a common MW scale. The filled part is what remains; the retired part is an outline in the selection accent. Labels read "5,015 → 1,275 MW".
- **Tasks:** T2 ("what remains on the grid").
- **Theory:** aligned bars on a common scale for comparing magnitudes. The retired part is drawn as the *absence* of fill, so the bar's full length still shows the starting point (before/after in one mark). Fuel colours are the shared mapping, and the accent means "in the basket", as everywhere else.

### D31. System balance: generation by fuel vs. demand, diverging net imports, basket on the same scale
- **Decision:** four aligned rows on one TWh scale (OWID, 2017): generation stacked by fuel (fossil first), demand, net imports as a bar from a zero line (right = net importer, solid; left = net exporter, hatched), and the basket plants' 2017 generation as an accent outline.
- **Tasks:** T5 (can low-carbon supply and imports absorb the retirement?), T2.
- **Theory:** a diverging quantity needs a visible zero and two directions (Munzner: diverging attributes). The hatched/solid difference adds a second channel so exporter vs. importer doesn't depend on position alone. Putting the basket on the same scale as generation and demand answers the question "how big a gap is this?" by direct length comparison (Cleveland & McGill).
- **Alternatives:** a waterfall (needs a sequence of additions that our data doesn't define); a gauge (poor accuracy).

### D32. Coverage indicator in plain words
- **Decision:** "Plants in this database account for 65% of the Netherlands' 2017 electricity generation", plus how much of that is reported vs. estimated. The same ratio is a header stat ("Coverage 2017") on every country. Ratios above 100% get an explicit caveat.
- **Tasks:** T5 (`wri_coverage_ratio`), T2 (how far the basket figures can be trusted).
- **Theory:** communicating data uncertainty in the users' language. A ministry audience reads a sentence more reliably than a ratio.
- **Data issue:** across the 164 countries with both values, the median coverage is 77%, and 41 countries are below 50%. 16 countries exceed 105%, e.g. Luxembourg 250%, Armenia 206%, Bahrain 168%, where WRI's plant figures (mostly modelled estimates) exceed OWID's national total. We show the number with a caveat rather than capping it.

---

## M5: Presentation mode

### D33. Presentation mode: same views, exploratory controls removed
- **Decision:** a "Present" button (Esc to exit) switches to two columns: the country map with the basket plants ringed in the accent, labelled with name and MW, and everything else faded; and an "Impact of the proposal" column with the impact figures, remaining capacity, system balance and the electricity mix of the advised country and its comparison set. Search, chips, filters, tabs, the table and help text are hidden; the legend becomes static.
- **Tasks:** T2 (Analyze: Present; "clean, clutter-free visual mode … with clear callouts and summary charts").
- **Theory:** presentation vs. exploration: the same encodings (so the advisor's explanation carries over) with the interaction affordances removed. Focus + context (basket emphasised, other plants faded but present, so the official sees what remains). Direct labelling instead of a tooltip, because hovering doesn't work in a screen-shared slide-like view. Labels try four positions and skip only those that fit nowhere, so they never overlap.
- **Reuse:** the fading uses the same mechanism as brushing (D21), and the summary uses the same functions as the Phase-out tab (`data/basket.js`), so the two modes can't show different numbers.
- **Alternatives:** exporting a PNG or PDF (static, loses tooltips during Q&A); a separate slide template (duplicates the encodings).

---

## Renewable potential: data processing (Step 1)

### D34. Raster preprocessing: adaptive grids, true cell areas, yield tables
- **Decision:** a Python step (rasterio) turns the two global rasters (solar PVOUT 30″, 43,200 × 15,000; wind CF 9″, 144,000 × 57,600) into small per-country files. For each country part (polygons within 3° of each other) it writes (a) a display grid of at most about 300 × 300 cells, so small countries stay detailed and large ones stay light, and (b) a **yield table**: area in km² per yield bin, best first, read on a finer grid (at most 1,200 cells along the longer side). Cell areas are true spherical areas, R²·Δλ·(sin φ₁ − sin φ₂), because a lat/lon cell at 60° covers half the area of one at the equator. Every read is windowed and decimated, so GDAL serves it from the files' overviews; a full raster is never loaded. Runtime is about 25 s.
- **Tasks:** T1 (how far from potential), T3 (where the resource is), T2/T5 (replacement check).
- **Data:** spatial field (continuous, sequential): kWh/kWp/day and capacity factor (0–1).
- **Theory:** aggregation and level of detail for large data (Munzner ch. 13: reduce items before rendering). The yield table is a sufficient statistic for the "best land first" calculator, so the browser never needs the raw grid.
- **Alternatives:** shipping raster tiles (tens of MB, and the full grid in the browser); a fixed grid size for every country (Luxembourg gets 4 cells, Russia millions); computing in the browser from GeoTIFF (impossible at 14 GB).
- **Data issues:** solar has no data north of 65°N, so Iceland has **no solar data at all**. Partial solar coverage: Russia 48%, Greenland 10%, Norway 55%, Finland 64%, Sweden 71%, Canada 76%, USA 94% (Alaska), plus a gap over some islands (Cape Verde 74%). Partial wind coverage: Greenland 89%, Norway 98%, Canada 99%. (Corrected after D53; earlier figures for Russia and Fiji were distorted by the antimeridian bug.) 1,544 wind cells with slightly negative CF (minimum −0.011, physically impossible) are clipped to 0 and counted. "No data" is coded separately and never treated as 0.
- **Committed outputs:** the rasters (0.35 + 14 GB) are git-ignored; their derived files (5.3 MB) are committed so that `npm run dev` works without Python or the rasters.

### D35. Site resource per plant from the full-resolution rasters
- **Decision:** each plant gets `sitePv` (PVOUT × 365, kWh/kWp/yr) and `siteCf` (wind CF), sampled at its exact coordinates from the native grids. Point reads are cheap, so no downsampling is needed. Missing stays null (301 plants without solar, mostly north of 65°N; 2 without wind).
- **Tasks:** T2/T4: is an old fossil plant on a site with a strong solar or wind resource? (Usable as a plant-explorer axis in Step 5.)

### D36. Offshore wind: own EEZ only, missing stays missing
- **Decision:** offshore technical potential (World Bank / GWA 2019, GW) counts only the country's own Exclusive Economic Zone. Joint regime areas (8 countries), overlapping claims (7) and the Torres Strait protected zone (1) are reported but not added, so no sea area is counted twice. Missing values (15 in EEZ rows) stay null. A country with no rows has no sea zone in the data and shows "no offshore potential", not "missing".
- **Tasks:** T1, T5.

### D37. Resource background under the plant map (Off / Solar / Wind)
- **Decision:** a toggle draws solar PVOUT (kWh/kWp/yr) or wind capacity factor (%) as a background under the plants, in 6 classes of a **low-chroma slate** ramp (light = low). The classes span the **country's own range** (2nd–98th percentile by area), and the legend shows real values. "No data" is hatched, not drawn as low. A corner readout gives the exact value under the pointer.
- **Tasks:** T3 (where is the resource; spatial co-location of fossil plants and good renewable sites), T1.
- **Data:** continuous spatial field (sequential, quantitative) under discrete point marks (plants).
- **Theory:** layering: the background is a context layer and must stay low in the visual hierarchy, so it uses lightness only, with low chroma and a light top end, while the plants keep saturated hues, hairline strokes and the foreground. Sequential data → lightness ramp. The slate hue is not a fuel colour (greyer than wind's sky blue and hydro's blue), not the warm grey of the globe and not the accent. Country-relative classes, because the task is *within*-country location; absolute values are kept honest through the legend and readout.
- **Rendering:** the grid is lat/lon and the map is azimuthal equal-area, so each screen pixel block is inverse-projected into the grid (once per projection and zoom end); during zoom the cached image is stretched. 3.4 ms per zoom frame for Spain with the layer on.
- **Alternatives:** a global fixed scale (the Netherlands would be a single flat class); a multi-hue or viridis ramp (competes with fuel hues); contour lines (harder to read under 800 point marks); drawing the layer in insets too (too small to read; left out).

---

## Step 3: Potential vs. use (the main new view)

### D38. Potential vs. use as the first view after selection
- **Decision:** a new first tab, "Potential", answers the advisor's main question: *how much of its renewable potential does the country use?* It has two plain-language headlines ("Spain used 0.6% of its estimated solar potential; that potential could cover 8.2× its electricity demand"), an aligned bullet-chart row per resource (solar, onshore wind, offshore wind), the assumption sliders, momentum lines and a methods note. The Countries tab stays as a secondary reference.
- **Tasks:** T1 (how far from potential), T5 (supply vs. demand).
- **Data:** potential (derived, quantitative, TWh/yr, depends on assumptions), current generation and demand (OWID, quantitative), resource (C: solar, onshore, offshore).
- **Theory:** overview first, then zoom and filter, then details on demand (Shneiderman): the first view after selection summarises; the map gives the where. Words and numbers in the headline because the audience is a ministry (Munzner: annotations reduce the cognitive load of a presentation).

### D39. Bullet-chart rows on a LINEAR axis with an axis break
- **Decision:** each row has a light band (potential, in the fuel's own hue, so solar and wind are recognised from the shared mapping), a narrower solid bar (current generation) and one vertical tick across all rows (national demand). The axis is linear and sized to demand. A potential far beyond it runs to the edge with a break mark (⫽) and its value printed.
- **Theory:** bars encode length from a common zero, which is the most accurate channel for magnitude (Cleveland & McGill). On a log axis bar lengths are meaningless, and lay readers read them as linear, so **log was rejected** even though potential can be 10–100× demand. The axis break keeps the important comparisons (current vs. demand, potential vs. demand) at full resolution, and the extreme ratio is stated in words. Few's bullet graph (2006) is the model: one quantitative measure against a qualitative band and a reference marker.
- **Alternatives:** a log scale (rejected, see above); separate scales per row (rows could no longer be compared); a stacked bar of potential (potentials of different resources can compete for the same land, so stacking would suggest they add up).

### D40. Best-land-first calculator with assumption sliders linked to the map
- **Decision:** the usable land share *s* fills the land from the highest-yield cells down. That means the potential is a sum over the yield table, E = Σ A·s·ρ·yield·hours. Sliders set *s* and capacity density ρ for solar and onshore wind, and the capacity factor (plus floating foundations) for offshore. Moving a solar or wind slider switches the map to that resource and tints the cells in use with the accent, so the slider and the map are linked.
- **Defaults and sources:** solar ρ = **86 MW/km²** (Bolinger & Bolinger 2022, LBNL/IEEE JPV: median 0.35 MWdc/acre for fixed-tilt PV in 2019; it matches the atlas's fixed-tilt PVOUT per kWp, i.e. DC). Wind ρ = **3 MW/km²** (Denholm et al. 2009, NREL: about 34.5 ha/MW total project area; confirmed through secondary sources because the PDF was not accessible). Offshore CF = **42%** (IRENA 2025, global weighted average for new offshore wind in 2024). Usable land *s* = **1% solar, 5% wind**: placeholders without a source, labelled as such in the UI.
- **Theory:** dynamic queries (Shneiderman, Ahlberg): continuous controls with immediate feedback in two linked views make the assumptions tangible; the estimate is never shown as a fact. The accent tint means "selected/in use", as everywhere else (D2).
- **Simplifications (listed in the UI):** no land-use exclusions beyond *s*; solar and wind may claim the same land; one standard technology; annual energy only.

### D41. Momentum: solar and wind share since 2000 on one shared axis
- **Decision:** two small area-and-line charts (solar, wind) on the same y-axis, filled in the fuel colour, with a dark line on top (a pale yellow line alone would fall below the contrast requirement).
- **Tasks:** T1 (transition momentum). **Theory:** small multiples with a shared scale (Tufte), so the two growth curves are directly comparable.

---

## Step 4: Phase-out plan check

### D42. "Energy balance check, not a firm replacement plan"
- **Decision:** in the Phase-out plan tab, two aligned bars on one linear TWh axis: (a) the basket's 2017 generation, split into reported (solid) and estimated (hatched, dashed outline, the same convention as the badges), and (b) the new solar + onshore + offshore generation implied by the *current* sliders, in the shared fuel colours, with national demand as a reference tick. The axis is sized to demand and the basket; a larger renewable figure is broken (⫽) and its value and breakdown are printed. An ⓘ tooltip explains why equal annual TWh is not a replacement: solar and wind vary by hour and season, so storage, grid and backup matter.
- **Tasks:** T2 (can the shortlisted plants be replaced?), T5 (system balance).
- **Data:** generation (Q) with provenance (C, 2 values); renewable estimate (derived Q, assumption-dependent).
- **Theory:** aligned bars on a common scale for a direct magnitude comparison (Cleveland & McGill). Provenance stays visible in the aggregate (Rule 4). The title is deliberately honest about the level of evidence, so the view cannot be mistaken for a dispatch or adequacy study.
- **Alternatives:** a hourly or seasonal profile (no hourly data in our sources); a single "replaced: yes/no" indicator (hides the assumptions and the uncertainty).

---

## Step 5: Configurable plant explorer

### D43. One re-mappable scatter plot (x, y, size, colour) instead of a SPLOM or parallel coordinates
- **Decision:** the plant scatter plot gets four dropdowns: x and y from commissioning year, age in 2017, capacity (log), capacity factor 2017, site solar yield (PVOUT), site wind CF and fuel (a categorical band axis with jitter); size from none, capacity, capacity factor, site yields or age (√ scale, area ∝ value); colour from fuel or any quantitative attribute (cividis). Default: year × capacity, fuel colour, no size. Two-way brushing with the map, hover linking, basket rings, click-to-basket and the sortable table (now with site solar and wind columns) all keep working.
- **Tasks:** T4 (compare plants on user-chosen attributes), T2 (find candidates, e.g. *old, large fossil plants on sunny or windy sites*).
- **Data:** up to 6 quantitative attributes + 1 categorical; capacity is heavily skewed (log), CF and site CF have natural bounds [0, 1] (fixed domains).
- **Theory:** position on a common scale is the most accurate channel, so the two attributes being compared always get position, and the user chooses which two (Munzner: *change the view over time* / re-encoding is an interaction idiom). The less accurate channels (size, colour) are optional extras. Cividis is perceptually ordered and safe for colour-vision deficiency, and is a different hue family from the categorical fuel palette.
- **Missing values:** unknown x goes in a labelled strip right of the plot, unknown y in a strip above it, with deterministic jitter and the count in the label; unknown colour is a grey ring. Estimated CF is a square, impossible CF (< 0 or > 1) an × at the axis edge. Nothing is dropped or set to 0 (Rule 3). Example: all of Poland's largest coal plants have an **unknown commissioning year**, which only shows because of the strip.
- **Alternatives rejected:** a **scatter-plot matrix** (6×6 cells would each be about 70 px in the 1-screen layout; good for discovering correlations, but too small to read or brush single plants); **parallel coordinates** (handle many attributes but lose the 2D pattern, overplot heavily with thousands of lines, and missing values break the polylines); the fixed year × capacity plot (cannot answer "which fossil plants sit on good solar sites?").

---

## Step 6: Size encoding fix

### D44. Per-country size scale so area ∝ capacity holds for most plants
- **Problem:** with one global scale (0–22,500 MW, minimum radius 2.5 px), every plant under 179 MW was drawn at the minimum size: **84% of all plants**, so area did not encode capacity for most of them. The median plant is only 16.8 MW. With a global scale no visible minimum radius fixes that: even 1 px leaves 60% of plants at the minimum.
- **Decision:** the size domain is now the advised country's largest plant, with radii 1.25–22 px. Result: in the median country **100%** of plants are drawn to scale, and in 158 of 167 countries at least half (NLD 73%, POL 70%, DEU 50%, ESP 92%; USA and CHN 36%, which have thousands of very small plants). Hollow markers (unknown age) keep at least 2.25 px so the ring stays readable. The size legend picks round values for each country and says "compare sizes within this country only".
- **Tasks:** T1 (concentration in a few big plants), T3.
- **Theory / trade-off:** area ∝ value (√ scale) only works if most marks are above the visibility floor. We give up cross-country size comparability (which D13 had chosen) because the focus is now **one** advised country, and cross-country comparison happens in the Countries tab with aligned bars, a more accurate channel than circle area. The maximum radius was reduced from 28 to 22 px because the per-country domain makes large plants bigger in most countries (heavy overlap in the Ruhr area at 28 px); the min/max ratio, and so the share drawn to scale, barely changed.
- **Alternatives:** lowering only the minimum radius under the global scale (at most about 34% of plants to scale, at sub-pixel sizes); log-scaled area (breaks "area ∝ capacity", which readers assume).

---

## Feedback round (team review)

### D45. Solar background in yellow → orange → red
- **Decision:** at the team's request, the solar resource layer uses a light, slightly desaturated yellow–orange–red ramp (6 classes, L* ≈ 96 → 57); wind keeps the slate ramp.
- **Theory / trade-off:** the conventional "sunshine" palette is recognised instantly, and it is still a sequential ramp with one direction of lightness, so the order reads correctly. It shares hue families with the solar (yellow), gas (orange) and oil (vermillion) plant colours, which D37 had avoided. Mitigation: the background stays light and less saturated, while plants keep full saturation and a dark hairline stroke, so they separate by saturation and edge contrast rather than hue. Checked on Spain and the Czech Republic.

### D46. Potential (ceiling) separated from the plan's new build
- **Problem found in review:** one set of sliders meant both "how much potential exists" and "what the plan builds", so the plan always showed new solar and wind, even for a country whose current solar generation exceeded the estimated potential ("Czech Republic used 117% of its solar potential", yet new solar in the plan).
- **Decision:** the **Potential** tab now only defines the *ceiling* (usable land as % or exact km², capacity density, offshore CF). The **Phase-out plan** tab has its own *new build* per resource: "No new solar / onshore wind / offshore wind" by **default**, otherwise km² of new land (solar, onshore, best land first) or GW (offshore). New generation is **capped at the remaining potential** (potential − current generation), so new build can never exceed what the land allows. When current generation exceeds the estimate, the Potential tab says so in words instead of showing more than 100%, and new build for that resource is disabled.
- **Map:** potential land is drawn as an accent **hatch**, new-build land as a **solid** accent tint. Two levels of the same selection colour, distinguished by texture.
- **Tasks:** T2 (a plan only contains what the advisor adds), T1/T5 (the ceiling).
- **Theory:** separating model parameters (assumptions) from user decisions (plan) avoids a mode error; defaults must be neutral ("no new build"), so no generation appears without an explicit action.

### D47. Usable land as % or absolute km²
- **Decision:** every usable-land slider has an exact km² field next to it (both edit the same value). Ministries and planning documents state land in km² or hectares, not as a share of national territory. The "placeholder" badge is removed; that the share has no published default is explained in the methods note.

### D48. Sources that open on click
- **Decision:** the "default source" hover tooltip (a `title` attribute, invisible on touch and keyboard and slow to appear) is replaced by a native disclosure ("Default · source"), which opens in place with the full citation.
- **Theory:** details on demand must be reachable by every input method (WCAG 2.1, 1.4.13 / 2.1.1).

### D49. Quick selection by fuel
- **Decision:** the Phase-out tab has "Add all: Coal (n) / Gas (n) / Oil (n) / All fossil" toggle chips (click again to remove), and the Plants tab has "Select all of a fuel…", which sets the shared *brush* to all plants of that fuel (or all fossil / all renewables). The map then fades the rest, the table lists them, and "add all to basket" works as for a drawn brush.
- **Tasks:** T2 (a fuel-wide phase-out such as a coal exit is the most common scenario), T3.
- **Theory:** selection by attribute complements selection by position: the same shared brush state, so all linked views respond identically.

### D50. Electricity mix before → after the plan
- **Decision:** in the Phase-out tab, a sentence ("Renewables: 11% of the Czech Republic's electricity in 2017 → 17% after the plan; 30.6 TWh … not replaced") and a dumbbell chart on one 0–100% axis: renewables and fossil share before (open dot) and after (filled dot), plus a separate "not replaced" share when new renewables don't cover the basket.
- **Model (stated under the chart):** total generation stays at the 2017 level; the basket's 2017 generation is removed; new renewables replace it first, any surplus displaces remaining fossil generation, and any shortfall is shown, never hidden.
- **Theory:** a dumbbell (two points on a common scale joined by a line) encodes change as position and length, which is more accurate than two pie charts or side-by-side stacked bars for a before/after comparison (Cleveland & McGill). The shortfall is explicit, because an unreplaced gap is the main policy risk of a phase-out.

### D51. Globe drag on two axes only (no roll)
- **Decision:** horizontal drag changes longitude (spin around the north–south axis), vertical drag changes latitude (tilt, clamped at ±90°); the roll angle is always 0, so north stays up. This replaces versor (quaternion) dragging, which rotates freely in every direction.
- **Tasks:** T3 (navigate to a region). **Theory:** keep navigation predictable and reduce disorientation. A map reader relies on north-up; free 3D rotation added a degree of freedom the task doesn't need (Munzner: constrained navigation). Feedback from team testing.
- **Trade-off:** the grabbed point no longer stays exactly under the cursor (versor's property). Acceptable, because the movement stays proportional to the drag at any zoom (degrees per pixel scale with the globe's radius).

### D52. Zoom state survives hover and basket clicks
- **Bug fixed:** the country map's zoom behaviour was re-created whenever the drawing function changed, which happens on every hover and basket click, and each re-creation reset the view to the full country. Zoomed-in plants therefore could not be clicked. The zoom is now reset only when the map itself changes (another country or area, or a resize); the zoom handler calls the latest drawing function through a ref.
- **Theory:** zoom and filter must be stable for details on demand to work (Shneiderman): an interaction must not undo the user's navigation state.

### D53. Polygons crossing the 180° meridian split before rasterising
- **Bug fixed:** world-atlas polygons are spherical, and some rings cross the 180° meridian (mainland Russia through Chukotka, Wrangel Island, Fiji, Antarctica). The Python step used planar (shapely) geometry, so such a ring spanned lon −180…180 and became a **band around the whole Arctic**. It was rasterised as Russian land (a ring in the resource layer, about 1.9 million km² too much land in Russia's yield table, and a false "14% solar coverage" for Fiji). The browser maps were never affected; d3 works on the sphere.
- **Fix:** before rasterising, a ring spanning more than 180° of longitude is shifted to 0–360°, cut at 180°, and its eastern piece shifted back. The result is two planar polygons covering exactly the same land. Russia: 16.88 million km² (was 18.79); 3 grid parts (mainland, Chukotka east of 180°, Kaliningrad). Countries affected: RUS, FJI, ATA (listed in `index.json` as `antimeridianSplit`).
- **Lesson for the report:** mixing spherical (d3) and planar (GIS) geometry needs an explicit antimeridian rule; the bug was visible only in the polar view of Russia.

## Polish pass: declutter (interim report)

### D54. Show, don't explain: instructions in one overlay, explanations behind one ⓘ per view
- **Problem found in review:** the interface read like a report. Every view carried hint lines ("Click: advise · Shift-click: compare …"), legends carried method paragraphs, and the country header had a coverage sentence next to five stats. A user does not read this, and it competes with the data for attention.
- **Decision:**
  - Visible text is limited to view titles, axis labels with units, legend items with units, headline numbers, control labels and one short source line per view (plus the global footer).
  - All interaction instructions are in one **"How to use"** overlay in the header: a non-modal dialog that closes on Esc, on a click outside and with its close button, and returns focus to the button.
  - Explanations a user occasionally needs are behind at most **one ⓘ per view** (at most two sentences). It opens on hover or focus and pins on click, so it also works on touch and keyboard.
    - Country header: Coverage.
    - Potential: the OWID wind split.
    - Phase-out plan: the before → after model and the energy-balance caveat (one ⓘ per chart).
  - Longer method notes stay in at most one collapsed **"Method & sources"** per view.
  - The country header keeps 3 stats: Fossil electricity 2017, Capacity, Coverage (ⓘ).
  - Empty states are minimal ("No country selected yet", "No plants selected yet", basket "empty").
- **Headline numbers that depend on an assumption say so in the same sentence:** "… of its solar potential *as estimated with the land assumptions below*"; "… → 33% after the plan, *if total generation stays at the 2017 level*".
- **Theory:** data–ink ratio and the removal of non-data ink (Tufte); progressive disclosure and details on demand (Shneiderman); recognition over recall for controls, with instructions available on request (Nielsen heuristics 6 and 10). Accessible names (`aria-label`) keep the full interaction description for screen readers, so removing visible hints does not remove information for assistive technology.
- **Alternatives considered:**
  - A first-run tour: rejected, because it is modal and gets in the way at every screen share.
  - Hover-only `title` tooltips: rejected, because they are invisible on touch and keyboard (D48).

### D55. Resource backgrounds in hues no fuel uses (supersedes D45)
- **Problem found in review:** the yellow–orange–red solar ramp (D45) shares hues with solar (yellow), gas (orange) and oil (vermillion) plants, so solar plants disappeared into the yellow areas and gas plants into the orange ones. The slate wind ramp came close to the wind (sky blue) and hydro (blue) plants.
- **Decision:** both backgrounds use a muted single-hue sequential ramp in a hue no fuel uses, light tints only (6 classes):
  - Solar: grey → purple-grey (HCL h 305, C ≤ 20, L* 97 → 70).
  - Wind: grey → teal-grey (h 195, C ≤ 14, L* 97 → 68).
  - Chroma stays far below the fuel colours (Okabe–Ito), and the darkest class is lighter than every fuel except solar yellow, which keeps its dark stroke.
  - The potential-land hatch stays in the dark indigo accent, which contrasts with both ramps.
- **Check:** Germany with the solar and wind layers, with and without a deuteranopia simulation (Machado et al. 2009 matrix as an SVG filter). Every fuel stays separable from the background; the plants remain the strongest marks.
- **Theory:** colour is reserved for data, and each hue means one thing (fuel). Luminance carries the ordered resource value. A background is context, so it must have the lowest contrast on the map (Munzner: figure–ground, channel salience).
- **Alternatives:** the conventional YlOrRd "sunshine" ramp (recognisable, but it collides with three fuels); a grey-only ramp (safe, but solar and wind look identical).

### D56. Background on → "Fossil only" by default
- **Decision:** turning a resource background on switches the plant filter to *Fossil only*: about 1,300 plants on a heatmap is overplotting, and old fossil plants against good locations is the comparison the layer exists for (T3). The user can change the filter; turning the background off restores the filter they had before.
- **Theory:** reduce overplotting by filtering (Munzner: reduce, filter); a sensible default for the task, which the user can always override.

### D57. Potential headlines state their assumption
- **Problem:** "Germany used (2017) 10% of its estimated solar potential; that potential could cover 0.6× its electricity demand" reads like a fact, but it depends entirely on the default of 1% of land.
- **Decision:** one short sentence per resource, starting with the assumption and updating live with the sliders:
  - "With **1% of land** for solar: potential **376 TWh/yr** (0.6× demand). Solar generated **10%** of that in 2017."
  - Onshore wind uses its land share, offshore wind its capacity factor.
  - OWID does not split wind, so the "generated" share for wind is given against onshore + offshore together (onshore alone where there is no offshore).
  - When generation exceeds the estimate, the sentence says "generated **more than that**", never ">100% of potential".
- **Theory:** an estimate must carry its conditions where it is read (uncertainty communication; avoid false precision).

### D58. One year (2017) in the analysis tabs
- **Decision:** the 2017/2024 toggles in the Potential and Countries tabs are removed. Generation, demand and the potential comparison use 2017, the year of the plant data and the basket, so all tabs compare the same year. The momentum charts still run from 2000 to the latest complete year (they show a trend), with a thin dashed reference line at 2017.
- **Alternative:** keeping 2024 for "current use" is more up to date, but it mixes years within one analysis (2017 plants against 2024 shares). Revisit for the final version, once plant generation can be updated.

### D59. Assumption controls tidied
- **Decision:** each control shows label, value with unit, slider (and an exact km² field for land); one "reset" for all. The per-slider "Default · source" disclosures (D48) and "x GW could fit" notes are removed. The defaults and their sources are listed once under "Method & sources".

### D60. One summary chart in the Phase-out tab (supersedes the dot plot of D50)
- **Decision:** the "Electricity mix before → after" dot plot is removed. The energy-balance bar chart (basket's 2017 generation vs. the plan's new solar + wind, demand as reference) is the single summary. The before → after renewables share is one line under its title ("Renewables share of 2017 electricity: 33% → 39% with this plan · 211.3 TWh not replaced"). The model assumption moves into the chart's one ⓘ.
- **Why:** the two charts showed the same effect twice; one view per question (Munzner: avoid redundant views that cost screen space).

### D61. Generation totals: impossible values capped, checked against the national total
- **Problem found in review:** Germany with all coal in the basket showed **263.6 TWh**, more than national coal generation in 2017 (OWID: 241.3 TWh). Three plants with a capacity factor above 100% (e.g. Neurath at 150%) were counted as recorded.
- **Decision:**
  - In every total (basket, shares, coverage), a plant's 2017 generation is capped at capacity × 8,760 h (`generationForTotals`). The table and tooltip still show the recorded value with its ⚠ badge, and the Phase-out tab shows "⚠ N values capped at 100% CF".
  - Per fossil fuel, the basket total is compared with OWID's national TWh for that fuel. Where it is higher (by more than 0.5%), the KPI shows "⚠ above national" and its ⓘ gives both numbers; nothing is hidden or rescaled.
- **Results (all coal in the basket):**

  | Country | Coal plants | Before (TWh) | After (TWh) | OWID coal 2017 | Basket / national | Share of fossil gen. | Share of demand |
  |---|---|---|---|---|---|---|---|
  | Germany | 96 | 263.6 | 249.9 | 241.3 | 103.6% (flagged) | 75% → 71% | 45% → 42% |
  | India | 253 | 940.0 | 940.0 | 1,115.2 | 84.3% | 78% | 64% |
  | South Africa | 17 | 229.7 | 229.7 | 228.7 | 100.4% (within the 0.5% tolerance, not flagged) | 100% | 92% |

- **Why Germany is still above:** 83 TWh of Germany's coal total is WRI's *modelled* estimate (no reported value), and plant-level reporting differs from national statistics (e.g. net vs. gross generation, CHP plants classified as coal). South Africa's coal is entirely WRI-estimated.
- **Theory:** numbers must survive scrutiny. Physically impossible values are bounded in aggregates but stay visible at the item level, and every aggregate is reconciled with an independent national reference.

### D62. Positive toggles for new renewables (superseded by D69)
- **Decision:** "☑ No new solar / onshore wind / offshore wind" (double negatives, checked by default) became "☐ Add new solar / onshore wind / offshore wind", off by default. When on, the amount (km² or GW) is set with a slider; generation comes from the Potential tab's settings, best land first, capped at the remaining potential (D46).
- **Theory:** controls state the action they perform (Nielsen: match between system and the real world); negated labels raise the error rate.

### D63. Globe shrinks to an inset after selection (superseded by D67)
- **Decision:** before a country is selected, the globe takes a full column: it is the entry point (overview first). After selection it becomes a small inset (≈ 180 px). It stays interactive: click, shift-click, drag, zoom and keyboard all work. Its legend collapses to a thin 5-class strip (0–100%), the year slider and one ⓘ (encoding, outlines, source). The freed width goes to the map and the analysis panel (grid columns 0.42 : 1.9 : 1.35).
- **Theory:** Shneiderman's mantra, "overview first, zoom and filter, then details on demand". Once the task moves to one country, the overview becomes context and should cost less space (focus + context).

### D64. Presentation mode shows the argument, not the tools
- **Decision:** "Present" shows the country, the map with the basket highlighted and labelled, and a summary column with KPIs, the energy-balance chart with the renewables-share line, and the potential summary (assumption headlines and bullet chart). The comparison set is named in the header ("Compared with …"); its mix chart stays in the Countries tab, so the summary fits one screen even with a comparison set. All controls, ⓘ buttons and "Method & sources" are hidden. Remaining-capacity and system-balance charts stay in the exploration view.
- **Layout:** checked to fit without scrolling at 1440×900 and 1280×800. On short screens the KPIs go into one row.

### D65. Screen sizes
- **Checked:** 1440×900 and 1280×800, every tab (sized same-origin iframe, measuring scroll vs. client sizes). No page or panel scrolls horizontally.
  - The Potential tab fits at 1440×900; at 1280×800 it scrolls 24 px inside the tab.
  - The Phase-out tab scrolls inside the tab (as before); its basket list is a list.
- **Plant table:** short headers (Age, CF, Site PV, Site wind; full names on hover). Below 1400 px wide, the fuel is shown as a swatch only (name on hover), so the table never scrolls sideways.

### D66. Final check of the polish pass
- **Click-through** (Germany, India, South Africa at 1440×900):
  - Every tab, solar/wind layer on and off, a "Select all of a fuel" brush (coal), and an all-coal basket. No runtime errors.
  - Switching the layer takes 70–300 ms (India solar is the slowest). The filter switches to Fossil only and is restored when the layer is turned off.
- **Keyboard:**
  - Focus rings are visible on every control.
  - "How to use" opens with Enter and moves focus to its close button; Esc closes it and returns focus to the button.
  - ⓘ opens on focus and closes on Esc without leaving presentation mode.
- **How-to-use overlay:** updated for the background filter, "Add new …" toggles and ⓘ.
- **Fresh clone:** following the README (no rasters, no Python), `npm install` and `npm run build` succeed, and all 241 resource layers are available.
- **Year:** the Countries tab's 2017/2024 toggle is also removed (D58). The globe keeps its 2000–2024 year slider: it is the overview's trend control, not part of the 2017 analysis.

### D67. One map: country selection and comparison on the plant map (supersedes D63)
- **Request (team):** combine the globe with the map, so comparison countries are picked on the map and no separate globe panel is needed; add a recentre button.
- **Decision:**
  - The globe is the landing view inside the map panel until a country is chosen (overview first). After that the panel shows the country map, and the layout is two columns (map | analysis).
  - The country map now zooms out to the whole world: the azimuthal equal-area projection shows the full sphere instead of one hemisphere, and the minimum zoom fits the sphere.
  - Other countries have visible borders. Hover shows name, fossil share 2017 and plant count, and outlines the country (linked with the comparison chips and the Countries tab through the shared `hovered` state).
  - **Shift-click** adds or removes a comparison country (dashed accent outline and soft fill, as on the globe, with a legend item). **Click** advises it (the same rule as on the globe). Plants always take precedence over countries for clicks.
  - **"Recentre on {country}"** appears as soon as the view has moved (key `0` does the same).
  - Zoomed out beyond the country view, plant circles shrink with √k so they don't cover the neighbours. Tooltips clear when a zoom starts.
  - Presentation mode: no country interaction.
- **Hit testing:** pointer → zoom transform → `projection.invert` → lon/lat; candidates by lon/lat bounding box, then `d3.geoContains`. No extra DOM for 240 country paths.
- **Theory:** one spatial view instead of two juxtaposed ones saves a third of the screen width for the map and the analysis panel. Selection stays in context (the comparison countries are seen next to the advised one), and navigation is zoom-and-filter in one frame, with Recentre as the way back to the focus (Munzner: navigate, reduce juxtaposition).
- **Trade-offs:**
  - The fossil-share choropleth is shown only on the landing globe; on the map the fossil share is in the hover details and in the Countries tab. Shading neighbours would compete with the plants and the resource layer.
  - Far from the advised country the azimuthal projection distorts strongly, but it is only used to reach a country, not to read it.

### D68. Land in use on the map follows the sliders smoothly
- **Problem (team):** the hatched potential land moved only in jumps: 2% and 4% of land showed the same region. Cause: the map grid is quantised into 64 levels over the *global* range of the resource (solar 0–7.5 kWh/kWp/day), so one country spans only a few levels (Germany's solar: about 5), and a threshold on the level can only jump from level to level.
- **Decision:** the map now cuts the land **by area** instead of by value.
  - Every level above the boundary level is in use, plus the right share of the boundary level's cells, so the highlighted area equals the slider's share of the land.
  - Within a level, cells are ordered by grid distance to better land (spatial autocorrelation: land next to better land is likely better), with a smooth wave as tie-break. The area therefore grows outward in organic shapes, as the slider moves, instead of as random speckle.
  - The same cut drives the solid new-build land (Phase-out tab), which therefore always lies inside the hatched potential land.
  - The ranking is computed once per country when its grid is decoded (a breadth-first search per level, well under 50 ms).
- **Accuracy:** the *total* area and the numbers (TWh, GW) are exact; they come from the 200-bin yield table at full raster resolution. *Which* cells inside the boundary level are shown is an approximation, because the display grid has no finer values there. Stated here, not in the UI.
- **Alternative:** re-quantise each country's grid over its own value range in the Python step. It would be finer but still stepped, needs the rasters to rebuild, and gives a 5 MB change to committed data; possible for the final version.

### D69. Planning: retirements and proposed plants as a testable scenario
- **Request (team):** test realistic retirement and replacement scenarios.
- **Retire:** click a plant on the map (as before), find plants by name or fuel in the Phase-out tab, or use "All coal / oil / gas / fossil". Restore one ("restore") or all ("restore all"). A **Planning** button in the map toolbar shows the counts ("96 retired · 2 proposed") and opens the Phase-out tab; the active tab is now shared state.
- **Propose:** name, technology (solar PV, onshore wind, offshore wind, hydro, other renewables, nuclear, gas), MW and an assumed capacity factor (pre-filled per technology, always editable). "Add plant" puts the map into placement mode:
  - A small panel shows the draft, the clicked site and its validity, with Confirm / Cancel (Esc); the map still pans and zooms.
  - Onshore technologies must lie inside the advised country (`d3.geoContains` on its polygon). Offshore wind must lie in water (outside every country polygon). We have no maritime boundaries, so offshore locations are labelled **schematic**.
  - Confirmed proposals are diamonds in the technology's fuel colour with a name label, distinct from the circles of existing plants. The planning list shows their coordinates; removing a proposal removes its marker.
- **Numbers (2017 baseline):**
  - Proposal output = MW × CF × 8,760 h. The CF entered is always used; the site's resource value never replaces it.
  - Generation lost = 2017 generation of the retired plants: reported, else WRI estimate, capped at 100% CF (D61). Missing values are flagged, not counted as 0, and the national-total check (D61) is kept.
  - KPIs: retired capacity, generation lost, added capacity, new generation, shortfall or surplus (also as % of demand), national generation 2017 → after (G − lost + new).
  - Shares after the plan use max(before, after) generation as the denominator, so a shortfall cannot make the renewables share rise. The uncovered part is shown as "not covered".
- **Potential tab:** each row shows the ceiling, 2017 generation and the **headroom** (ceiling − 2017; all current wind counts against onshore, as OWID does not split wind). The plan's proposals are stacked on the bar (dashed). When they exceed the headroom, the row gets a ⚠, a warning line names the resource, and the proposals are flagged in the planning list. They stay in the scenario, so the assumption can be tested.
- **Session:** retirements and proposals are kept per country in `sessionStorage` (wrapped in try/catch; without storage the app works, the plan just isn't kept after a reload).
- **Replaced:** the area-based "Add new solar / onshore wind / offshore wind" controls (D46, D62). Concrete proposals are the one way to add generation, so the solid "new build" land on the map no longer appears; the hatched potential land remains.
- **Theory:** a what-if workflow (Munzner: *produce* / *derive*; Shneiderman: details on demand, with a reversible scenario and undo via restore). Direct manipulation on the map for location, a form for the attributes, and immediate feedback in linked views (map, KPIs, balance, Potential flags). Flagging instead of blocking keeps the advisor in control of the assumptions.

### D70. "Add plant to match demand"
- **Request (team):** one choice (technology), one click; the plant is named, given a capacity factor and sized automatically, and counts at once.
- **Demand gap (2017):** demand − (generation − retired + proposed), from OWID's 2017 demand and generation. The button is disabled when there is no gap or when demand or generation is missing. Retired plants without 2017 generation are flagged ("the gap uses available records only").
- **Capacity factor**, shown with its source before adding:
  - Offshore wind: the Potential tab's offshore capacity factor.
  - Otherwise: the country's **capacity-weighted 2017 fleet CF** for that fuel, Σ(CF × MW) / Σ MW over plants with a usable value (reported or WRI estimate, 0 < CF ≤ 1). It is "usable" with at least 3 such plants or ≥ 25% of the fuel's capacity. GPPD does not split wind, so onshore wind uses the whole wind fleet (labelled).
  - Otherwise: the technology's default, labelled "scenario assumption".
- **Capacity** = gap × 10⁶ / (CF × 8,760) MW, so the plant's estimated output covers the gap exactly. Name: "{technology} (demand match n)".
- **Location optional:** the proposal has no site (lon/lat null) and counts immediately; "Place on map" starts the same placement mode (D69) for that proposal, with the same site rules.
- **Consistency fix:** after-plan shares and "not covered" now use 2017 *demand* (2017 generation when demand is missing) as the reference, the same as the demand gap. For a 2017 exporter like Germany, a plan that covers demand no longer shows "not covered 8%". The KPIs now name both balances: "Output shortfall/surplus (new vs. retired output)" and "National generation … · demand 592 · gap / covered".
- **Caveat seen in testing:** WRI's estimated generation gives Germany's 2017 solar fleet a capacity factor of 16.7%, above typical German values (~10–11%). The fleet CF is shown with its source, so the advisor can switch to a manual proposal with their own CF.

### D71. Compare maps (two countries side by side)
- **Request (team):** with the advised country and exactly one comparison country, a "Compare maps" button shows the comparison country's plant map beside the advised one. The request assumed the globe column, which D67 removed. Adapted: the comparison map gets its own column on the left (comparison | advised | analysis), the two maps have equal width on desktop, and they stack on narrow screens. Clicking again closes it, and it closes automatically when the selection changes (advised country, comparison set, URL, or presentation mode).
- **Reuse:** the same country view in a read-only *compare* role, with independent pan and zoom (Recentre), plant details on hover, the resource readout, insets, and its own legend. The fuel filter and the resource layer are shared state, so both maps always show the same layers. Retiring, placing plants and picking countries stay on the advised map; the comparison map shows no plan and no brush (both belong to the advised country).
- **Labels:** "Comparison country" (dashed accent frame, as comparison countries everywhere) vs. "Country being advised".
- **One scale for both maps:** sizes use the larger of the two countries' largest plants, and the resource classes span both countries' yield tables. Without this, the per-country scales (Step 6, D45) would make the same circle or shade mean different values on the two maps. The legends say "same scale on both maps".
- **Theory:** juxtaposition of two small multiples with shared encodings and independent navigation (Munzner: juxtapose; Gleicher et al. 2011 on comparison designs). Shared scales are a precondition for comparing by eye.
- **Limit:** at 1280 px each map area is about 220 px wide next to its legend; at 1440 px about 280 px. Readable, but compact.

## Explanations removed from UI (for report)

The text below was removed from the interface in D54. It is kept verbatim (with example values for Germany, 2017) for use in the report and presentation.

### Header and comparison bar
- Empty comparison: "none yet: shift-click the globe or use '+ compare' in search".

### Globe (World overview)
- After selection (D63): the five labelled class swatches, the outline legend and the source line collapse into a thin strip plus an ⓘ.
- Hint under the title: "Click: advise · Shift-click: compare · drag, scroll".
- Tooltip footer: "Click to advise · shift-click to compare" and "In comparison · shift-click to remove" (the status "Country being advised" / "In comparison" remains).

### Country view (plant map)
- Empty state: "Select the country you are advising: click it on the globe or search for it by name or ISO code. Its power plants will appear here, coloured by fuel and sized by capacity."
- Header stats removed: **Plants** (count; now in the Coverage ⓘ) and **Fossil capacity** (share of capacity; per-fuel shares are in the fuel legend).
- Coverage sentence: "Plants in this database account for 74% of Germany's 2017 electricity generation (above 100%: WRI estimates and OWID totals disagree; read as approximate)." Now a stat with an ⓘ.
- Map caption hint: "Click a plant: basket · scroll: zoom · drag: pan · keys: arrows, +/−, 0, N/P, Enter".
- Presentation, empty basket: "The basket is empty: exit presentation and click plants to add them."
- Basket summary, empty: "click plants to add".
- No plants: "No power plants are recorded for {country} in the Global Power Plant Database. That does not mean it has none: the database is incomplete for many smaller countries and territories."
- Few plants: "Only {n} plants recorded for {country}. The map is likely incomplete."
- Fuel legend channel: "colour · click to filter".
- Size legend: "Scaled to Germany's largest plant (3,430 MW): compare sizes within this country only. Plants under 11 MW are drawn at the minimum size (50% of plants)." The legend title now says "circle area, this country's scale".
- Age legend: "Age is unknown for 24% of this country's capacity. Those plants are kept in every total and never treated as new."
- Resource legend:
  - "Scaled to this country's range. PV output of a standard fixed-tilt system. Source: Global Solar Atlas 2.0 (Solargis / World Bank, ESMAP)."
  - "Capacity factor of an IEC class 2 turbine at 100 m. Source: Global Wind Atlas 4.0 (DTU / World Bank, ESMAP)."
  - "No data for x% of the land (the atlas stops at 65°N)."
  - "Potential land (Potential tab): …"
  - "New build in the plan: …"
- Presentation legend: "Ring = proposed for phase-out; other plants faded."
- "About the data" is renamed "Method & sources" (still collapsed; content unchanged).

### Analysis panel
- Empty state: "Select the country you are advising to compare its plants, compare it with other countries and plan a phase-out."

### Plants tab
- Encoding legend: "Colour = fuel (legend beside the map) · hollow = commissioning year unknown". The same encoding is explained by the map's legends.
- Brush hint: "or drag in the plot to brush a group (the map shows it); click a point to add it to the basket."
- CF legend: "× outside 0–100% (data error)".
- Table: "Showing the first 200 of N plants in this order. Brush or sort to see others."
- Table: "E = capacity factor based on WRI's estimated generation · ⚠ = impossible value (outside 0–100%), shown as recorded."
- Plant tooltip: "Impossible value: likely a reporting error in the source (shown as recorded)." and "Click to add to the phase-out basket" / "In the phase-out basket · click to remove".

### Potential tab
- Per-slider disclosures "Default · source" with the full citation (now listed once under Method & sources) and notes "306 GW could fit" / "53 GW could fit".
- Year toggle 2017 / 2024 (D58); the same toggle "2017 (reference) / 2024 (latest)" in the Countries tab.
- Hint: "Estimates under the assumptions below, not forecasts." The headline now says "as estimated with the land assumptions below".
- Note under the bars: "*OWID does not split wind, so all current wind is on the onshore row." Now an ⓘ.
- Assumptions heading: "the ceiling, best land first · new build is set in the Phase-out plan".
- Headline when generation exceeds the estimate: "… raise the usable land below. No new {solar} can be added in the plan until it does."
- "Method, sources and simplifications" is renamed "Method & sources" (still collapsed; content unchanged).

### Presentation mode
- Panels no longer shown when presenting (still in exploration): remaining capacity by fuel, system balance, and the country comparison mix chart (D64).

### Countries tab
- Hint: "Advised country (marked) and comparison set." / "Add comparison countries: shift-click the globe or '+ compare' in search."
- Small multiples note: "Same y-axis (0–100%) in every panel. Vertical line: the year shown in the bars above."

### Phase-out plan tab
- Intro: "Impact of the N plants in the phase-out basket for Germany." / "The basket for Germany is empty. Click plants on the map or in the plant comparison to add them."
- Data notes, shortened to items: "N plants without 2017 generation data (not in the GWh total)."; "⚠ N plants with an impossible capacity factor (counted as recorded)."; "N non-fossil plants in the basket (counted in MW, not in fossil shares)."
- New-build heading: "best land first, within the potential (Potential tab)"; result notes "(capped at the remaining potential)" and "no remaining potential at these assumptions".
- The whole "Electricity mix before → after" dot plot (D60) and its ⓘ.
- Mix chart: "Open dot = 2017, filled dot = after the plan. Assumes total generation stays at the 2017 level: new renewables replace the basket first, any surplus displaces other fossil generation, any shortfall ('not replaced') must come from imports, remaining plants, storage or lower demand." Replaced by a key and an ⓘ.
- Energy balance title: "Energy balance check, not a firm replacement plan". Hover text: "Annual energy only. Solar and wind vary by hour and season, while fossil plants can run on demand, so replacing them also needs storage, grid capacity and backup. Equal TWh per year is a necessary check, not proof that the replacement works." Now an ⓘ.
- Energy balance note: "The plan adds no new solar or wind (set new build above), so nothing replaces the basket yet." / "Add plants to the basket to compare."
- System balance: "Net imports: bar to the right of 0 = net importer, hatched bar to the left = net exporter."
- Coverage paragraph: "Plants in this database account for 74% of Germany's 2017 electricity generation (X of Y TWh). Reported values alone cover 41%; the rest is WRI's estimate. Above 100%: WRI estimates and OWID totals do not fully agree, so read shares as approximate." Now a stat line.
