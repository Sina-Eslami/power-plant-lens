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
