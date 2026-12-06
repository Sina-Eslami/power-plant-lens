# power-plant-lens
Data visualizations and dashboards supporting consultancy on transitioning fossil fuel power plants to renewable energy.

> **Running the dashboard:** see [Install and run](#install-and-run-from-a-clean-machine) below. The team's dataset description and task analysis come first; the dashboard documentation (architecture, design decisions, sources and AI assistance) follows after them. Design rationale per decision is in [DESIGN_LOG.md](DESIGN_LOG.md).

Secondary dataset description:

Source: Our World in Data (OWID) File: data/owid_energy.csv Rows: ~19,495 | Columns: 129

This dataset provides comprehensive, longitudinal energy statistics for countries and regions worldwide. Each row represents a country/region–year pair and covers a wide range of energy metrics, including:

Production & Consumption — Total energy consumption and production per capita and in absolute terms (TWh), broken down by fuel type: coal, oil, gas, biofuels, nuclear, hydro, solar, wind, and other renewables.
Electricity — Generation, demand, net imports, and carbon intensity of electricity, along with per-capita and share-of-total figures for each energy source.
Low-carbon & Renewables — Dedicated metrics for low-carbon electricity, renewables (including and excluding bioenergy), tracking their growing role in the global energy mix.
Year-over-year Changes — Annual absolute and percentage changes for major energy categories, enabling trend analysis over time.
Economic & Demographic Context — GDP and population figures that allow normalization and cross-country comparison.
Key Columns
Column	Description
country	Country or region name
year	Reference year
iso_code	ISO 3166-1 alpha-3 country code
population	Total population
gdp	Gross Domestic Product (USD)
*_twh	Absolute energy in terawatt-hours
*_per_capita_kwh	Per-capita energy in kilowatt-hours
*_share_pct	Share of total energy/electricity (%)
*_annual_change_pct/twh	Year-over-year change
electricity_carbon_intensity_gco2eq_per_kwh	Grid carbon intensity
Notes
Data covers multiple decades and includes both individual countries and regional aggregates (e.g., ASEAN (Ember), continental groupings).
Many cells are NaN for earlier years or smaller countries where data is unavailable.
Energy values use terawatt-hours (TWh) for totals and kilowatt-hours (kWh) for per-capita figures.



# Task Analysis & Task Abstraction Guide

This document defines **what** our target user—an energy-transition advisor working with one national government at a time—needs to accomplish, **why** each analytical step matters in the real world, and **which exact columns and derived metrics** from our two datasets power each view. Use this guide when designing visual encodings, linked interactions, and data pipelines.

---

## Core Workflow & Design Philosophy

The advisor operates in two distinct modes that our interface must support seamlessly:

1. **Exploration Mode (Global $\rightarrow$ Regional $\rightarrow$ Plant):** Scouting the globe without forced country pre-selection, diagnosing where fossil-fuel capacity is structurally locked in, and testing plant retirement candidates against grid constraints.
2. **Presentation Mode (Evidence Packaging):** Curating a shortlist of high-priority fossil plants and presenting clear, persuasive spatial and quantitative evidence to government officials.

Because real-world energy policy depends on external constraints absent from raw CSVs (e.g., nuclear moratoriums, land-use laws, or regional grid bottlenecks), **our tool must never output a black-box automated ranking**. Instead, it exposes multi-attribute evidence across coordinated views so the advisor can apply domain judgment.

### Quick Reference Matrix

| ID | Level | Domain Task | Abstract Task (Munzner) | Primary UI / Visual Role |
| --- | --- | --- | --- | --- |
| **T1** | **High** | Assess fossil lock-in | **Analyze** (*Discover, Derive*) | Global overview + macro trend & concentration indicators |
| **T2** | **High** | Design phase-out plans | **Analyze** (*Present*) & **Query** (*Summarize*) | Interactive plant shortlisting, scenario builder & presentation state |
| **T3** | **Mid** | Scout global-to-regional clusters | **Search** (*Explore, Locate*) | Scrollable, multi-scale 3D globe with spatial point/cluster layers |
| **T4** | **Low** | Compare countries and plants | **Query** (*Compare*) | Linked side-by-side comparison charts / sortable detail table |
| **T5** | **Low** | Assess system supply-demand | **Query** (*Summarize*) & **Analyze** (*Derive*) | Country/regional energy balance gauges, stacked mix & emissions charts |

---

## Task 1 (High): Assess Fossil Lock-In

* **Domain Definition:** Hypothesize which countries or sub-national regions face severe transition inertia because their fossil-fuel electricity capacity is concentrated in a small number of massive plants, tied to an aging fleet, and coupled with high grid carbon intensity.
* **Task Abstraction — Analyze (*Discover, Derive*):** Explore multivariate distributions and temporal trajectories across spatial partitions to generate hypotheses regarding structural entity concentration, entity age, and macro-level intensity metrics.

### Why This Task Is Valuable for the User

Before inspecting individual generators, an advisor needs to understand *why* a country's power sector is hard to decarbonize. Two countries can both generate 60% of their electricity from fossil fuels, yet face completely different transition challenges:

* **Concentrated Lock-In:** A grid dominated by three 2,000 MW coal plants cannot retire one without risking immediate blackouts unless massive replacement capacity is ready.
* **Distributed / Aging Lock-In:** A fleet of dozens of 45-year-old gas and oil turbines nearing end-of-life presents an immediate, lower-risk opportunity for phased replacement.
* **Regional Heterogeneity:** In large nations (such as the United States, Canada, China, or India), national averages hide stark regional divides—for example, coal-heavy industrial belts versus hydro- or wind-rich provinces. Unconstrained exploration lets the advisor spot these patterns immediately.

### Required Dataset Features

| Dataset | Exact Columns Needed | Purpose in Visualization |
| --- | --- | --- |
| **Global Power Plant Database (WRI)** | `country`, `country_long`, `gppd_idnr`, `latitude`, `longitude`, `primary_fuel`, `capacity_mw`, `commissioning_year` | Filter fossil fuels (`Coal`, `Gas`, `Oil`, `Petcoke`), group spatially by country or viewport bounds, and measure fleet size, concentration, and age. |
| **Our World in Data (`owid_energy.csv`)** | `iso_code`, `country`, `year`, `electricity_carbon_intensity_gco2eq_per_kwh`, `fossil_fuels_electricity_share_pct`, `coal_electricity_share_pct`, `gas_electricity_share_pct`, `renewables_electricity_share_pct`, `fossil_fuels_energy_annual_change_pct` | Contextualize infrastructure lock-in with national grid carbon intensity and multi-year transition momentum (2000–present). |
| **Derived Metrics** | `plant_age` (`reference_year - commissioning_year`), `fossil_capacity_share`, **Capacity Concentration Index** (e.g., Herfindahl–Hirschman Index [HHI] or Top-$N$ plant share of national fossil MW), `capacity_weighted_mean_age` | Quantify structural lock-in so countries/regions can be shaded, sized, or ranked visually on the globe and summary charts. |

### Visualization & Implementation Guidance

* **Support sub-national inspection:** Do not lock concentration and age metrics strictly to national borders. Allow users to zoom into a region on the globe and dynamically recompute local fossil share and capacity concentration for the visible area.
* **Handle missing age carefully:** `commissioning_year` is missing for **50.06%** of WRI plants. Never drop plants with `NULL` commissioning years when calculating total capacity or concentration—compute age metrics over known plants while displaying the `% of capacity with unknown age` as a confidence indicator.
* **Exclude OWID aggregates:** Filter `owid_energy.csv` to valid ISO-3 country codes (`iso_code` present and matched to WRI's 166 countries) so regional aggregates like `"World"` or `"Europe"` do not distort country distributions.

---

## Task 2 (High): Design Phase-Out Plans

* **Domain Definition:** Prioritize specific fossil-fuel plants for retirement using multi-dataset technical and environmental evidence combined with external policy constraints, and package the resulting retirement sequence into a clear visual proposal for government officials.
* **Task Abstraction — Analyze (*Present*) & Query (*Summarize*):** Apply user-defined multi-attribute filtering and ranking rules to select subsets of primary entities, and package spatial layouts alongside aggregated quantitative summaries for stakeholder communication.

### Why This Task Is Valuable for the User

This task bridges **exploration** and **presentation**—the core deliverable of the advisor's job. Government decision-makers rarely act on raw spreadsheets; they need a defensible, visual narrative showing *which* plants should close first (e.g., oldest, highest-emitting, lowest utilization), *how much* generation needs to be replaced, and *what* remains on the grid afterward. Keeping the selection human-in-the-loop allows the advisor to exclude plants protected by grid-stability rules or local politics while documenting a transparent rationale.

### Required Dataset Features

| Dataset | Exact Columns Needed | Purpose in Visualization |
| --- | --- | --- |
| **Global Power Plant Database (WRI)** | `gppd_idnr`, `name`, `country`, `latitude`, `longitude`, `primary_fuel`, `other_fuel1`–`other_fuel3`, `capacity_mw`, `commissioning_year`, `owner`, `generation_gwh_2013`–`2019`, `estimated_generation_gwh_2017` | Identify individual retirement candidates, evaluate multi-fuel conversion options (`other_fuel1`–`3`), group by utility `owner`, and calculate retired MW/GWh. |
| **Our World in Data (`owid_energy.csv`)** | `iso_code`, `year`, `electricity_demand_twh`, `electricity_emissions_mtco2eq`, `electricity_carbon_intensity_gco2eq_per_kwh`, `renewables_electricity_share_pct`, `electricity_net_imports_share_of_demand_pct` | Show government officials the macro impact of the proposed phase-out (e.g., share of national demand affected and projected emissions reduction). |
| **Derived Metrics** | `plant_age`, `capacity_factor_2017`, `cumulative_retired_mw`, `cumulative_retired_gwh`, `estimated_co2_offset_mt` | Summarize the cumulative effect of the advisor's selected phase-out basket in real time. |

### Visualization & Implementation Guidance

* **Interactive Phase-Out Basket / Watchlist:** Allow the advisor to click plants on the globe or detail table to add them to a `"Proposed Phase-Out Plan"` (or assign retirement tiers like *Phase 1: Immediate*, *Phase 2: Medium-Term*).
* **Live Impact Readout:** As plants are added to the plan, dynamically update a clean summary header showing total capacity retired (MW), share of national fossil generation displaced (%), and remaining grid capacity.
* **Presentation View / State:** Provide a clean, clutter-free visual mode (hiding exploratory debug controls and highlighting selected plants on the globe with clear callouts and summary charts) so the advisor can screen-share or export views directly for ministry briefings.

---

## Task 3 (Mid): Scout Global-to-Regional Clusters

* **Domain Definition:** Traverse an unconstrained spatial view from a global overview down to sub-national regions to locate geographic clusters of large or aging fossil-fuel plants relative to existing renewable energy installations.
* **Task Abstraction — Search (*Explore, Locate*):** Traverse continuous 2D/3D multi-scale spatial coordinates to locate dense point clusters and evaluate spatial co-occurrence between distinct categorical entity groups.

### Why This Task Is Valuable for the User

Tabular summaries tell an advisor *how much* coal or gas a country has, but only a spatial view reveals *where* that infrastructure sits. Seeing that aging coal plants cluster in a specific industrial corridor—while major solar or wind farms are already operating nearby—immediately suggests viable transmission tie-ins and regional replacement strategies. Conversely, discovering an isolated fossil cluster with zero nearby renewables flags transmission bottlenecks that must be solved before retirement.

### Required Dataset Features

| Dataset | Exact Columns Needed | Purpose in Visualization |
| --- | --- | --- |
| **Global Power Plant Database (WRI)** | `gppd_idnr`, `name`, `country`, `latitude`, `longitude`, `primary_fuel`, `capacity_mw`, `commissioning_year`, `geolocation_source` | Plot every plant geographically; distinguish fossil fuels (`Coal`, `Gas`, `Oil`, `Petcoke`) from renewables (`Solar`, `Wind`, `Hydro`, `Geothermal`, `Biomass`) and `Nuclear`. |
| **Our World in Data (`owid_energy.csv`)** | `iso_code`, `year`, `solar_electricity_share_pct`, `wind_electricity_share_pct`, `hydro_electricity_share_pct`, `nuclear_electricity_share_pct`, `fossil_fuels_electricity_share_pct` | Provide country-level context when zoomed out at global or continental scales before individual plant markers resolve. |
| **Derived Metrics** | `plant_age`, `fuel_supercategory` (`Fossil` vs. `Renewable` vs. `Nuclear/Other`), spatial density / cluster aggregation at low zoom levels | Prevent overplotting when zoomed out and highlight spatial co-location between fossil clusters and renewable generation hubs. |

### Visualization & Implementation Guidance

* **Semantic Zooming on the Globe:**
* *Global zoom:* Aggregate plants into country/regional glyphs or clustered proportional symbols so ~35,000 points do not overlap into unreadable clutter.
* *Country/Regional zoom:* Transition smoothly to individual plant markers where **color hue** encodes `primary_fuel` (using a perceptually distinct palette separating fossil fuels from renewables) and **size/area** encodes `capacity_mw`.


* **Layer Toggles:** Give the advisor fast toggles to isolate `Fossil Only`, `Renewables Only`, or `Overlay Both` so spatial co-occurrence can be inspected without visual interference.

---

## Task 4 (Low): Compare Countries and Plants

* **Domain Definition:** Compare countries across national energy mixes, fossil dependency, and lock-in indicators, and compare individual candidate fossil plants across nameplate capacity, age, fuel type, utilization rate (capacity factor), and ownership.
* **Task Abstraction — Query (*Compare*):** Compare both aggregated spatial partitions and individual entities across multiple sequential quantitative, derived ratio, and categorical attributes to establish relative rankings.

### Why This Task Is Valuable for the User

Once the advisor identifies a target region or cluster on the globe, decision-making requires precise side-by-side comparison at two levels:

1. **Cross-Country Benchmarking:** Showing government officials how their country's fossil share, grid carbon intensity, or renewable growth compares against regional neighbors or economic peers creates political urgency.
2. **Plant-Level Triage:** Deciding between retiring Plant A (800 MW, 42 years old, 35% capacity factor, state-owned) versus Plant B (900 MW, 12 years old, 78% capacity factor, private utility) requires comparing five attributes simultaneously—something impossible from map markers alone.

### Required Dataset Features

| Dataset | Exact Columns Needed | Purpose in Visualization |
| --- | --- | --- |
| **Global Power Plant Database (WRI)** | `gppd_idnr`, `name`, `country`, `primary_fuel`, `other_fuel1`–`other_fuel3`, `capacity_mw`, `commissioning_year`, `year_of_capacity_data`, `owner`, `generation_gwh_2013`–`2019`, `estimated_generation_gwh_2013`–`2017`, `generation_data_source`, `estimated_generation_note_2017` | Populate side-by-side plant comparison views, evaluate fuel-switching capability (`other_fuel1`–`3`), and identify utility owners for regulatory engagement. |
| **Our World in Data (`owid_energy.csv`)** | `iso_code`, `country`, `year`, `fossil_fuels_electricity_share_pct`, `coal_electricity_share_pct`, `gas_electricity_share_pct`, `oil_electricity_share_pct`, `renewables_electricity_share_pct`, `solar_electricity_share_pct`, `wind_electricity_share_pct`, `hydro_electricity_share_pct`, `electricity_carbon_intensity_gco2eq_per_kwh`, `renewables_energy_annual_change_pct` | Compare national electricity mixes, decarbonization rates, and carbon intensities across peer countries. |
| **Derived Metrics** | `plant_age`, `capacity_factor_2017` (`generation_gwh_2017 / (capacity_mw * 8.76)`), `generation_source_flag` (`Reported` vs. `Estimated`) | Enable apples-to-apples utilization comparisons across plants of different sizes. |

### Visualization & Implementation Guidance

* **Dual-Level Comparison Views:**
* *Country Comparison Panel:* Use normalized stacked bar charts or small-multiple slope/line charts (comparing `coal`, `gas`, `oil`, `hydro`, `wind`, `solar`, `nuclear` shares and carbon intensity across selected countries).
* *Plant Comparison Panel:* Provide a synchronized sortable table paired with a multi-attribute chart (e.g., scatter plot of `plant_age` vs. `capacity_mw` sized/colored by `capacity_factor_2017`, or parallel coordinates / dot plots for shortlisted plants).


* **Data Provenance & Outlier Badges:**
* Explicitly tag whether a plant's 2017 generation is **Reported** or **Estimated** (using estimates reduces 2017 missingness from 72.81% to 4.41%, but estimates carry model uncertainty).
* Flag the ~200 anomalous `capacity_factor_2017` values falling outside `[0, 1]` with a visual warning badge rather than silently displaying >100% utilization.



---

## Task 5 (Low): Assess System Supply-Demand

* **Domain Definition:** Aggregate fossil plant capacity and electricity generation within a selected country or region and evaluate those totals against national electricity demand, total grid emissions, net electricity imports, and economic scale (GDP and population).
* **Task Abstraction — Query (*Summarize*) & Analyze (*Derive*):** Aggregate entity-level sequential quantitative values within spatial partitions and correlate them with macro-level sequential and diverging tabular attributes to assess system balance.

### Why This Task Is Valuable for the User

Retiring fossil plants in isolation without checking national supply-demand balance leads to unrealistic recommendations. A country with rapidly growing per-capita electricity demand, low GDP per capita, and heavy reliance on cross-border electricity imports faces a far tighter constraint than a wealthy nation with flat demand and surplus low-carbon generation. This task grounds plant-level retirement choices in macroeconomic and grid-adequacy reality.

### Required Dataset Features

| Dataset | Exact Columns Needed | Purpose in Visualization |
| --- | --- | --- |
| **Global Power Plant Database (WRI)** | `country`, `latitude`, `longitude`, `primary_fuel`, `capacity_mw`, `generation_gwh_2017`, `estimated_generation_gwh_2017`, `generation_gwh_2013`–`2019` | Sum total installed MW and annual GWh (converted to TWh via `÷ 1000`) by fuel type within the selected country or region. |
| **Our World in Data (`owid_energy.csv`)** | `iso_code`, `country`, `year`, `electricity_demand_twh`, `electricity_demand_per_capita_kwh`, `electricity_generation_twh`, `electricity_emissions_mtco2eq`, `electricity_carbon_intensity_gco2eq_per_kwh`, `electricity_net_imports_twh`, `electricity_net_imports_share_of_demand_pct`, `low_carbon_electricity_twh`, `renewables_electricity_twh`, `gdp`, `population` | Benchmark aggregated plant output against total national demand, trade balance (net importer vs. net exporter), emissions, and economic capacity. |
| **Derived Metrics** | `wri_coverage_ratio` (`sum(WRI generation TWh) / OWID electricity_generation_twh`), `gdp_per_capita` (`gdp / population`), `target_fossil_share_of_demand` | Measure how completely WRI represents the country's grid (~72% globally) and test whether low-carbon supply + imports can absorb plant retirements. |

### Visualization & Implementation Guidance

* **System Balance Summary Bar / Waterfall:** Show national `electricity_demand_twh` alongside generation broken down by fuel (`coal`, `gas`, `oil`, `nuclear`, `hydro`, `wind`, `solar`) and `electricity_net_imports_twh` (using a diverging visual cue since net imports can be negative for net exporters).
* **Coverage Transparency:** Because WRI covers ~72% of global power capacity and annual reported plant generation has high missingness (72%–82%), display a clear **Database Coverage Indicator** comparing summed WRI generation against OWID's national `electricity_generation_twh` for the selected year (defaulting to **2017** for maximum plant-level completeness, while allowing temporal inspection of OWID macro trends from **2000 onward**, where OWID completeness is ~96%).
* **Cross-Year Integrity:** When visualizing multi-year plant generation changes (`2013–2019`), restrict year-over-year plant totals to the subset of plants observed in *both* years so reporting dropouts do not create fake generation drops.

---

## Shared Data Engineering Rules for the Team

To keep all views consistent across the codebase, enforce these shared rules in the preprocessing layer:

1. **Join Key:** Map `WRI.country` (ISO-3) $\rightarrow$ `OWID.iso_code` (166 of 167 WRI countries match; handle the single unmatched code explicitly in metadata).
2. **Filter OWID Non-Countries:** Drop rows in `owid_energy.csv` lacking a valid 3-letter country `iso_code` (e.g., `"World"`, `"High-income countries"`, `"Africa"`) from all country-level rankings and distributions.
3. **Preserve Missing States:** Keep `commissioning_year = NULL` plants in all spatial and capacity aggregations, encoding their age as `"Unknown"` rather than `0` or dropping them.
4. **Separate Reported vs. Estimated Generation:** Store `generation_gwh_2017` and `estimated_generation_gwh_2017` with an explicit provenance flag so users always know when a capacity factor relies on modeled estimates.

---

# Dashboard documentation


**Power Plant Lens** is an interactive dashboard for an energy-transition advisor who advises one national government at a time. It implements the task analysis above (T1–T5); every view exists because of one or more of those tasks. Current views:

0. **Main question** (new focus): *how much of its renewable potential is the advised country using, where is that potential, and which fossil plants could it replace?* Other countries are a reference only.
1. **World overview** (T1, T3, T4): a rotatable globe shaded by the fossil share of electricity (OWID, year slider, default 2017). Click a country to zoom in and show its plants on a neutral globe that still rotates and zooms. Shift-click to add a country to the comparison set.
2. **Country search** (T3): type a country name, ISO code or common alias (e.g. "USA", "UK", "Holland"). `Enter` advises, `Shift+Enter` or "+ compare" adds to the comparison.
3. **Comparison bar** (T4): the country being advised and the comparison set as removable chips. With exactly one comparison country, **Compare maps** opens that country's plant map beside the advised one (equal width, own pan and zoom, hover details, the same fuel filter and resource layer, one shared size and colour scale); editing stays on the advised map. Click again, or change the selection, to close it.
4. **Country plant view** (T1, T2, T3): every power plant of the advised country, coloured by fuel and sized by capacity, zoomable out to the whole world (hover another country for its fossil share, click to advise it, **shift-click to add it to the comparison**, "Recentre on …" to return), with Fossil / Renewables layer toggles, click-to-filter legend, hollow markers for unknown age, Reported/Estimated badges, and click-to-add to the **phase-out basket**.
5. **Potential vs. use** (T1, T5; tab "Potential", shown first): per resource (solar, onshore wind, offshore wind) the estimated potential (the ceiling), 2017 generation, the **headroom** (ceiling − 2017) and the plan's proposed plants stacked on the bar, with a ⚠ flag when proposals exceed the headroom under user-set assumptions vs. current generation and demand, in short sentences that state their assumption ("With 1% of land for solar: potential 376 TWh/yr …") and as aligned bullet rows, all for 2017; assumptions (usable land as % or km², capacity density, offshore capacity factor) that also hatch the potential land on the map; momentum lines since 2000.
6. **Resource background on the map** (T3): Off / Solar / Wind layer under the plants (Global Solar / Wind Atlas), in muted purple-grey (solar) and teal-grey (wind) ramps that no fuel colour uses. Turning a layer on shows fossil plants only; turning it off restores the previous filter.
7. **Plant explorer** (T4, T2; tab "Plants"): a configurable scatter plot (x, y, size, colour from year, age, capacity, capacity factor, site solar yield, site wind CF, fuel) with a 2D brush linked to the map, labelled strips for unknown values, and a sortable detail table.
8. **Country comparison** (T4, T1; tab "Countries", reference): for the advised country and the comparison set, the electricity mix as 100% stacked bars, carbon intensity, and small-multiple line charts of fossil share since 2000.
9. **Phase-out plan** (T2, T5; tab "Phase-out plan", or the **Planning** button on the map): **retire** plants by clicking them on the map, finding them by name or fuel, or with "All coal / oil / gas / fossil"; restore one or all. **Add plant to match demand** (choose a technology, one click: named automatically, capacity factor from the country's 2017 fleet, the Potential tab for offshore wind, or a labelled assumption, sized to cover the 2017 demand gap; site optional, "Place on map" later). **Propose** new plants by hand (name, technology, MW, assumed capacity factor), placed on the map as labelled diamonds (onshore inside the country, offshore wind in water, offshore locations schematic); output = MW × CF × 8,760 h. KPIs: retired and added capacity, generation lost (2017, reported or WRI-estimated, missing flagged), new generation, shortfall or surplus, national generation 2017 → after; an *energy balance* chart (retired vs. proposed, with renewables and fossil shares before → after). The plan is kept per country for the browser session. Also: its live impact (MW, share of fossil capacity, 2017 GWh reported vs. estimated, share of fossil generation and demand; generation above 100% capacity factor is capped, and a basket total above OWID's national figure for that fuel is flagged), remaining capacity by fuel, the national system balance (generation by fuel, demand, net imports) and a database coverage indicator.
10. **Presentation mode** (T2; "Present" button, `Esc` to exit): a clean two-column view for a screen share: the map with the basket plants labelled, the impact KPIs, the energy balance and the potential summary. No controls or help.

The desktop dashboard puts the map and analysis tabs side by side. The globe stays visible as you zoom into a country and inspect its plants. Interaction help is in the **How to use** button in the header. On screens smaller than about 1100 × 620 it falls back to one scrolling column.

Why each design choice was made (task, data type, theory, alternatives) is recorded in **[DESIGN_LOG.md](DESIGN_LOG.md)**.

Course: TU/e JBI100 Visualization. All visual rendering is done with D3 v7; React only handles layout and state.

## Install and run (from a clean machine)

You only need **Node.js**. Python is not required.

1. **Install Node.js 20 LTS or newer** (Node 18.18 is the minimum) from <https://nodejs.org/>. Check it in a terminal:
   ```bash
   node --version   # should print v20.x or higher
   ```
2. **Get the code** (skip this step if you already have the folder):
   ```bash
   git clone <repository-url> power-plant-lens
   cd power-plant-lens
   git checkout feature/globe-country-view   # until this branch is merged into main
   ```
3. **Install the dependencies**. This downloads them into `node_modules/` and takes about a minute:
   ```bash
   npm install
   ```
4. **Start the dashboard**:
   ```bash
   npm run dev
   ```
   This first converts the raw CSV into the JSON files the browser needs, which takes about a second, and prints a short data report. It then starts a local server and opens the dashboard in your browser. If the browser doesn't open, go to the address it prints, usually <http://localhost:5173/>.
5. Stop the server with `Ctrl + C`.

**Production build (optional):** `npm run build` writes a static site to `dist/`. Preview it with `npm run preview`. Because the data is loaded with `fetch`, open it through a web server, not by double-clicking `index.html`.

**Sharing a view:** the advised country and the comparison set are kept in the URL, e.g. `http://localhost:5173/#NLD;compare=DEU,BEL`. Reloading or sharing that link opens the same selection.

### Renewable-resource layers (optional rebuild, needs Python)

The solar and wind layers come from two large rasters that are **not in git**. Their small derived outputs (5.3 MB, `data/derived/renewables/`) **are** committed, so steps 1–5 above work without Python or the rasters. Rebuild them only if you change the processing:

1. Download by hand (the atlases' terms forbid automated or bulk access to their web apps; our scripts never download anything):
   - **Solar:** [Global Solar Atlas](https://globalsolaratlas.info/download/world), *World*, GIS data, **PVOUT** (LTAy_AvgDailyTotals, GeoTIFF, ≈ 350 MB). Put `PVOUT.tif` (and its `.xml`/`.pdf` metadata) in `data/`.
   - **Wind:** [Global Wind Atlas](https://globalwindatlas.info/en/download/gis-files), *World*, **Capacity Factor, IEC class 2, 100 m** (GeoTIFF, ≈ 14 GB). Put `cf_iec2_cog_100m.tif` in `data/`.
2. Create a Python environment and install the four packages (one time):
   ```bash
   python3 -m venv .venv
   .venv/bin/pip install -r scripts/renewables/requirements.txt
   ```
3. Run `npm run data` once (the script needs the country shapes and plant list it writes), then:
   ```bash
   .venv/bin/python scripts/renewables/build_renewables.py   # ≈ 25 s on a laptop (M-series Mac)
   npm run data                                              # merges the new outputs
   ```

### River map layer (optional source files)

Keep the HydroRIVERS v1.0 global `.shp`, `.shx`, and `.dbf` files together in `data/` with the base name `HydroRIVERS_v10`. The usual data build prepares per-country subsets in `public/data/rivers/`. The rest of the dashboard runs without these inputs.

Select **Rivers** above a country map to see reaches with estimated long-term discharge of at least 10 m³/s. The layer shows river flow from [HydroRIVERS](https://www.hydrosheds.org/products/hydrorivers) and uses the dashboard’s country boundaries to clip the lines.

### Troubleshooting
| Problem | Fix |
|---|---|
| "The data files could not be loaded" | Start with `npm run dev` (not by opening `index.html` directly). That command generates `public/data/`. |
| `npm` is not found | Node.js isn't installed or not on your PATH. Repeat step 1 and open a new terminal. |
| Port 5173 is in use | Vite picks the next free port automatically. Use the address it prints. |

---

## How to use it

| Where | Mouse / touch | Keyboard |
|---|---|---|
| Anywhere | "How to use" (header) lists all interactions; ⓘ shows a short explanation on hover, focus or click | `/` jumps to the search field; `Esc` closes the overlay or an ⓘ |
| Search | click a result to advise it; "+ compare" adds it to the comparison | `↑` `↓` move, `Enter` advises, `Shift+Enter` toggles comparison, `Esc` closes (press again to clear), `Home` / `End` |
| Globe (until a country is chosen) | drag to rotate, scroll or pinch to zoom, hover for details, click to advise, **shift-click to compare**; year slider below | `Tab` to the globe, then arrows rotate (`Shift` for bigger steps), `+` / `−` zoom, `Enter` advises the country at the centre, `Shift+Enter` toggles it in the comparison |
| Comparison bar | `×` removes a comparison country; hovering a chip outlines it on the globe | `Tab` to the `×` buttons |
| Country map | scroll to zoom, drag to pan, hover a plant for details, **click a plant to add/remove it from the phase-out basket**, click an inset to show it in the main map; zoomed out: hover another country for details, click to advise it, **shift-click to compare**, "Recentre on …" returns | arrows pan, `+` / `−` zoom, `0` recentres, `N` / `P` step through plants from largest to smallest, `Enter` toggles the current plant in the basket |
| Fuel filters | layer buttons (Fossil + renewables / Fossil only / Renewables only); click a legend row to hide or show that fuel | `Tab` to the buttons, `Enter` / `Space` |
| Plant comparison | drag to brush (the map dims everything else), click empty space to clear, click a point to add it to the basket, hover for details; choose x, y, size and colour; "Select all of a fuel…" brushes a whole fuel | the table below is sortable (`Tab` to a column header, `Enter`) and has a basket checkbox per plant |
| Country comparison | hover a row or trend panel to outline that country on the globe (2017) | the same values are in a screen-reader table |
| Analysis tabs | click Potential / Plants / Countries / Phase-out plan | `Tab` to the tab row, `←` `→` switch tabs |
| Potential | drag the sliders: the map switches to that resource and tints the best land in use; "reset" restores the sourced defaults | sliders are native range inputs (arrow keys) |
| Map background | Choose Solar, Wind, or Rivers above the map. Solar and Wind show a value under the pointer. Rivers use line width and colour to represent estimated discharge. | `Tab` to the buttons |
| Plant explorer | choose x, y, size and colour in the dropdowns above the plot | native selects |
| Phase-out plan | "Planning" (map toolbar) opens it; find plants by name or fuel and retire them; "All coal / oil / gas / fossil"; "restore" / "restore all"; proposed plant form → "Add plant" → click a site on the map → Confirm / Cancel (`Esc`); `×` removes a proposal and its marker | form fields and buttons are keyboard accessible | `Tab` to the `×` buttons |
| Presentation | "Present" (top right) / "Exit presentation" | `Esc` exits |

---

## Architecture

Three layers, each with one job:

1. **Preprocessing** (`scripts/build-data.mjs`, Node): turns the two raw CSVs into small JSON files and applies the team's Shared Data Engineering Rules once (ISO3 join, OWID aggregates dropped, unknown commissioning years kept as `null`, reported and estimated generation stored separately). It runs automatically before `npm run dev` / `npm run build`.
2. **Shared state** (`src/state/`): `DataProvider` loads the dataset-wide files once and per-country files on demand (`usePlants`, `useOwid`). `SelectionProvider` is the single store for everything views share: the **main country**, the **comparison set**, the hovered country, the **hovered plant**, **brushed plants**, the **phase-out basket**, the **fuel filter** and **presentation mode**. The main country and comparison set are mirrored in the URL hash. Views never talk to each other directly. They read and write this store, which is what links them: e.g. a plant hovered in one plant view is highlighted in every other, and a legend filter applies to every plant view.
3. **Views** (`src/components/`): React handles layout, controls and accessibility; D3 does all drawing (globe and plants on canvas for speed, static map context and legends in SVG). Encodings shared by several views (fuel colours, size scale, derived metrics) are defined once (`design/tokens.js`, `data/fuel.js`, `CountryView/encoding.js`, `data/derive.js`) so every view encodes the same attribute the same way.

## Project structure

```
data/                                  raw datasets (unchanged, as provided)
scripts/build-data.mjs                 preprocessing: CSV → public/data/*.json (runs automatically)
public/data/                           GENERATED, git-ignored (never edit by hand)
src/
  main.jsx, App.jsx                    entry point and page layout
  app.css                              global layout (responsive grid)
  design/tokens.css                    UI design tokens: neutrals, the single accent, type, spacing, motion
  design/tokens.js                     DATA colour tokens (fuel palette, sequential ramp), defined once
  data/fuel.js                         fuel grouping (8 groups + unclassified), shared by the pipeline AND the UI
  data/derive.js                       derived plant metrics: 2017 generation + provenance, capacity factor, age
  state/data.jsx                       loads shared data once; usePlants(iso3) / useOwid(iso3) load one country on demand
  state/selection.jsx                  shared state (country, comparison, plants, basket, filters) + URL hash sync
  components/Globe/                    globe (React shell + pure-D3 renderer)
  components/CountrySearch/            ARIA combobox, matching logic, aliases
  components/ComparisonBar/            advised country + comparison chips
  components/AnalysisPanel/            the tabbed third column (Potential / Plants / Countries / Phase-out plan)
  components/Potential/                potential vs. use view (bullet rows, sliders, momentum)
  components/CountryView/resourceLayer.js  solar/wind background: inverse-projected grid, cached per zoom
  data/potential.js                    best-land-first potential calculator + sourced defaults
  scripts/renewables/                  Python: atlas GeoTIFFs → data/derived/renewables/ (committed outputs)
  data/derived/renewables/             per-country resource grids + yield tables, plant site values (5.3 MB)
  components/PhaseOut/                 basket impact, remaining capacity, system balance, coverage
  data/basket.js                       basket summary, coverage ratio and system balance (pure functions)
  components/PlantScatter/             plant scatter (canvas + SVG axes/brush) and sortable plant table
  components/CountryComparison/        mix bars, carbon intensity, fossil-share small multiples
  components/PlantTooltip/             plant details shared by every plant view
  components/CountryView/              country map: parts (insets), encodings, canvas plant layer, legends
  components/Tooltip/                  shared tooltip
```

### Data pipeline
`scripts/build-data.mjs` reads `data/globalpowerplantdatabasev130/global_power_plant_database.csv`, `data/owid_energy.csv` and the Natural Earth 1:50m country boundaries (from the `world-atlas` package), and writes:

| File | Contents |
|---|---|
| `world.topo.json` | country geometry with **ISO 3166-1 alpha-3** ids (world-atlas uses ISO numeric codes) |
| `countries.json` | one summary per country: plant count, total MW, MW and count per fuel group, data completeness |
| `plants/<ISO3>.json` | one record per plant with only the fields the UI needs (incl. 2017 generation, reported and estimated kept separate); loaded on demand when a country is selected |
| `owid-fossil-share.json` | fossil share of electricity for every country, 2000–2024 (globe) |
| `owid/<ISO3>.json` | the OWID columns named in the task analysis for one country, 2000–2024; loaded on demand |
| `meta.json` | dataset facts used in legends and notes |
| `match-report.json` | every country that didn't match cleanly between the two sources |

The generated files are **not committed**. The CSV is the single source of truth, so the JSON can never be out of date, and teammates won't get merge conflicts on large generated files.

### Country matching report
Generated on every run; current result:

- 236 map units matched directly by ISO numeric → alpha-3 code.
- **Kosovo**: no ISO code. The database uses the non-standard `KOS`; matched by name.
- **Ashmore and Cartier Islands**: has the same ISO code as Australia (036), so it was merged into `AUS`.
- **French Guiana (`GUF`)**: Natural Earth draws it as part of France, and the database itself lists plants there under both `GUF` (6) and `FRA` (9). Nothing is re-coded. On the globe it remains part of France, and the `GUF` country view still gets its own outline. `GUF` is reachable through search.
- **Map units without an ISO code**: Somaliland, N. Cyprus, Indian Ocean Ter., Siachen Glacier. They are shown as "no data".
- **OWID**: 220 countries with a valid 3-letter ISO code are kept; 40 aggregates and uncoded entities ("World", "Europe", "High-income countries", …) are dropped. **Kosovo** is the one WRI country with no OWID match, because OWID lists it without an ISO code. Its fossil share shows as "no data". The newest OWID year (2025) is incomplete and is not offered; the slider runs 2000–2024.
- **74 map units have no plants in the database** (e.g. Greenland, Chad, Somalia, many small islands). They are hatched on the globe and say "no data". The full list is in `public/data/match-report.json`.

---

## Design decisions (What / Why / How)

> The full, per-decision record (task served, data types, theory, alternatives considered) is **[DESIGN_LOG.md](DESIGN_LOG.md)**. This section is a summary.

**Data (What):** the WRI Global Power Plant Database v1.3.0 has 34,936 plants in 167 countries. Each plant has a location (lat/lon), a quantitative attribute (capacity in MW, 1–22,500) and a categorical attribute (primary fuel, 15 values). Commissioning year is missing for 50% of plants and owner for 40%. The tooltip shows those gaps as "unknown" and never fills them in.

**Tasks (Why):** see the task analysis (T1–T5) at the top of this README.

**Encodings (How):**
| Channel | Encodes | Why |
|---|---|---|
| position (equal-area map) | plant location | Spatial data. An azimuthal equal-area projection centred on each area keeps plant density truthful, unlike Web Mercator's inflated high latitudes. |
| circle **area** (`d3.scaleSqrt`) | capacity | We judge circles by area, so radius ∝ value would exaggerate large plants. The domain is global (0–22,500 MW), so a circle means the same MW in every country. Plants under ≈ 180 MW are drawn at a 2.5 px minimum so they stay visible (stated in the legend). |
| hue | fuel group (8 + unclassified) | Hue is the strongest channel for categories. Okabe–Ito colours are colour-blind safe. Fossil fuels are dark or warm, nuclear has its own hue, and renewables are cool, yellow or green. |
| filled vs hollow marker | commissioning year known / unknown | Unknown age (50% of plants) stays visible and is never drawn as "new". |
| globe fill lightness (5 classes) | fossil share of electricity | Ordered data → luminance; low-chroma single hue so it can't be confused with a fuel hue or the accent. |
| one accent colour | selection (advised country, comparison, basket) | Colour is reserved for data. The indigo accent is not a fuel hue, so "selected" can't be read as a fuel. Solid = advised, dashed = comparison. |
| hatching + near-white tone | "no data" | Two channels, so no data is never mistaken for a low value. |

**Fuel groups** (defined in `src/data/fuel.js`, colours in `src/design/tokens.js`; the 8 groups match OWID's electricity-mix categories, so plant-level and national views use the same categories and colours):
| Group | Raw `primary_fuel` values |
|---|---|
| Coal | Coal, Petcoke |
| Oil | Oil |
| Gas | Gas |
| Nuclear | Nuclear |
| Hydro | Hydro |
| Wind | Wind |
| Solar | Solar |
| Other renewables | Biomass, Geothermal, Wave and Tidal, Waste |
| *Unclassified* (neutral grey, not a fuel group) | Storage, Cogeneration, Other (219 plants, 0.6%) |

*Waste* is grouped as renewable by team decision. Note that the IEA and the EU count only the biodegradable part of municipal waste (about half) as renewable. Changing this is a one-line edit in `fuel.js`.

**Other choices:**
- **Insets for detached areas** (`parts.js`): fitting the whole USA or France into one box makes the mainland tiny. Polygons more than 400 km apart become separate boxes, each fitted with its own projection, and any box can be swapped into the main map. Plants whose coordinates fall *outside* the country outline are shown in their own box labelled "Outside the outline". These are either territories that Natural Earth maps separately (Puerto Rico and Guam for the USA) or coordinate errors in the source data (e.g. a Dutch plant located in Indiana, Spanish plants with swapped lat/lon). We show them as recorded rather than silently dropping them.
- **Canvas for plants and the globe**: the USA has 9,833 plants and the globe has about 240 detailed shapes, both redrawn every frame while zooming or rotating. Canvas keeps this at about 2 ms per frame (measured: 9,833 US plants on a retina screen). Hit-testing uses a `d3.quadtree` for plants and `projection.invert` + `d3.geoContains` for countries. Static map context and legends stay in SVG.
- **Semantic zoom**: zooming moves plants apart but keeps circle sizes, so overlapping plants separate and the size legend stays valid.
- **Draw order**: plants are drawn largest first, so small plants on top are never hidden. Hover picks the top-most circle.
- **Globe rotation**: dragging rotates around two axes only (horizontal drag = longitude, vertical drag = latitude, clamped at the poles), so north always stays up. Selecting a country animates along a great circle (`d3.geoInterpolate`). With `prefers-reduced-motion` it jumps instead.

**Accessibility:**
- Everything works by keyboard (see the table above), with visible focus rings.
- The search follows the WAI-ARIA combobox pattern.
- Live regions announce search results and keyboard-stepped plants.
- Text colours meet WCAG AA (contrast ratios are listed in `tokens.css`).

### Adding a view later
Write a self-contained component that reads `useSelection()` and `useData()` (and `usePlants` / `useOwid` for per-country data) and place it in `App.jsx`. No existing view needs to change. Use the shared encodings (`FUEL_GROUPS`, `makeRadius`, `derive.js`) so the new view encodes attributes the same way, and write hover / brush / basket changes through the shared actions so it is linked to every other view.

---

## Sources and AI assistance

### Datasets
| Dataset | Use | Licence |
|---|---|---|
| [Global Power Plant Database v1.3.0](https://datasets.wri.org/dataset/globalpowerplantdatabase), World Resources Institute (2021) | all plant data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Our World in Data energy dataset](https://github.com/owid/energy-data) (`data/owid_energy.csv`), built from Ember and the Energy Institute *Statistical Review of World Energy* | national electricity mix, carbon intensity, demand, generation, net imports, 2000–2024 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Natural Earth](https://www.naturalearthdata.com/) Admin 0 countries, 1:50m (v4.1.0), via [world-atlas](https://github.com/topojson/world-atlas) 2.0.2 | country boundaries | Natural Earth: public domain; world-atlas: ISC |

Citation: Global Energy Observatory, Google, KTH Royal Institute of Technology in Stockholm, Enipedia, World Resources Institute. 2019. *Global Power Plant Database*. Published on Resource Watch and Google Earth Engine.

| [Global Solar Atlas 2.0](https://globalsolaratlas.info) (Solargis, for the World Bank Group / ESMAP): `data/PVOUT.tif`, PVOUT long-term average of daily totals (kWh/kWp/day), 30″ (≈ 1 km), 60°S–65°N, data period up to 2025, file dated April 2026 | solar resource layer, solar potential, site PVOUT per plant | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with a mandatory mediation/arbitration addition ([terms](https://globalsolaratlas.info/support/terms-of-use)) |
| [Global Wind Atlas 4.0](https://globalwindatlas.info) (DTU, with the World Bank Group / ESMAP, data by Vortex): `data/cf_iec2_cog_100m.tif`, capacity factor of an IEC class 2 turbine at 100 m (fraction 0–1), 9″ (≈ 250 m), 64°S–80°N | wind resource layer, onshore wind potential, site CF per plant | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([terms](https://globalwindatlas.info/en/about/TermsOfUse)) |
| [World Bank Data360](https://data360.worldbank.org), Global Wind Atlas offshore technical potential: `data/WB_GWA.csv` (2019, GW, fixed and floating foundations, per sea zone) | offshore wind potential (own EEZ only) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

OWID citation: Hannah Ritchie, Pablo Rosado and Max Roser (2023), "Energy", published online at OurWorldinData.org.

Solar attribution (as requested by the [Terms of Use](https://globalsolaratlas.info/support/terms-of-use)): Data obtained from the “Global Solar Atlas 2.0, a free, web-based application is developed and operated by the company Solargis s.r.o. on behalf of the World Bank Group, utilizing Solargis data, with funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalsolaratlas.info

Wind attribution (as requested by the [Terms of Use](https://globalwindatlas.info/en/about/TermsOfUse)): Data obtained from the Global Wind Atlas version 4.0, a free, web-based application developed, owned and operated by the Technical University of Denmark (DTU). The Global Wind Atlas version 4.0 is released in partnership with the World Bank Group, utilizing data provided by Vortex, using funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalwindatlas.info. Reference: Davis, N. N. et al. (2023), *The Global Wind Atlas: A high-resolution dataset of climatologies and associated web-based application*, Bulletin of the American Meteorological Society 104(8), E1507–E1525, https://doi.org/10.1175/BAMS-D-21-0075.1.

`data/WB_SOLAR_ATLAS.csv` (counts of solar measurement stations) is deliberately not used.

### Libraries
| Library | Version | Use | Licence |
|---|---|---|---|
| [D3](https://d3js.org/) | 7.9.0 | all rendering: projections, scales, paths, zoom, transitions, quadtree | ISC |
| [React](https://react.dev/) + react-dom | 18.3.1 | layout, state, search UI | MIT |
| [topojson-client](https://github.com/topojson/topojson-client) | 3.1.0 | TopoJSON → GeoJSON in the browser | ISC |
| [Vite](https://vite.dev/) + @vitejs/plugin-react | 6.4.6 / 4.7.0 | dev server and build (dev only) | MIT |
| [topojson-server](https://github.com/topojson/topojson-server) | 3.0.1 | re-encode geometry with ISO3 ids (build only) | ISC |
| [i18n-iso-countries](https://github.com/michaelwittig/node-i18n-iso-countries) | 7.14.0 | ISO numeric ↔ alpha-3 table (build only) | MIT |
| [d3-dsv](https://github.com/d3/d3-dsv) | 3.0.1 | CSV parsing (build only) | ISC |

Techniques and references:
- Okabe, M. & Ito, K. (2008), *Color Universal Design* (colour palette).
- Versor dragging after Jason Davies and Mike Bostock.
- WAI-ARIA Authoring Practices 1.2, combobox pattern.

### AI assistance
The dashboard code was built with **Claude Code (Anthropic, model Claude Opus 5.5)**, used as a coding assistant under the team's direction:

- **Generated with AI support:**
  - nearly all dashboard code: `scripts/build-data.mjs` and everything in `src/`
  - the code comments
  - the dashboard documentation part of this README and the first draft of `DESIGN_LOG.md` (the rationale entries)
  - the inspection of the CSV's actual columns and values
  - the country-matching analysis
- **Written by the team (not AI):** the dataset description and the task analysis (T1–T5) at the top of this README, and the data-exploration notebook.
- **Decided by the team:**
  - the task and requirements: D3 for rendering, the linked views per milestone, the encodings asked for (choropleth of fossil share, layer toggles, hollow unknown-age markers, provenance badges, phase-out basket)
  - grouping *Waste* under renewables
  - showing detached territories as separate inset boxes
  - generating the data at build time instead of committing it
- The AI found the data issues reported above (the Kosovo code, French Guiana coded under two countries, Australia's duplicate ISO code, and plants with coordinates outside their country). They were checked against the raw data.

The team is responsible for reviewing the code and the design rationale before submission.


---

## Diagrams, Flow Charts & Wireframes

### 1. End-to-End User Workflow Flowchart

```mermaid
flowchart TD
    Start(["Landing: Global 3D Globe"]) --> SelectCountry["Select Advised Country (Click Globe or CountrySearch)"]
    SelectCountry --> Explore["Exploration Mode: Country Map + Analysis Tabs"]

    Explore --> T1["Tab: Potential (T1, T5) - Adjust solar/wind/offshore assumptions & inspect headroom"]
    Explore --> T4["Tab: Plants (T4, T2) - Scatterplot + sortable table; brush/hover/filter plants"]
    Explore --> T3["Tab: Countries (T4, T1) - Benchmark mix, carbon intensity & trends"]
    Explore --> T2["Tab: Phase-out plan (T2, T5) - Retire plants & propose replacements"]

    SelectCountry -.->|"Shift-click Globe or + compare"| Compare["Add Comparison Country (ComparisonBar)"]
    Compare -.->|"Toggle Compare Maps (1 country)"| CompareMode["Compare Maps Mode: Side-by-side equal-scale maps"]

    T2 -->|"Click 'Present' button"| PresentMode["Presentation Mode: Clean Map + Impact Summary"]
    PresentMode -->|"Esc or 'Exit presentation'"| Explore
```

### 2. Task-to-View & Linked-Interaction Architecture

```mermaid
flowchart LR
    subgraph Store["Shared State (selection.jsx)"]
        S1["main / comparison (ISO3)"]
        S2["hoveredPlant / brushed"]
        S3["hiddenFuels / resourceLayer"]
        S4["basket (retirements) / proposals"]
        S5["assumptions / presenting / compareMaps"]
    end

    subgraph Spatial["Spatial Views"]
        Globe["Globe (T1, T3) - Fossil share luminance, zoom"]
        Map["CountryView / PlantMap (T2, T3) - Fuel hue, capacity area, solar/wind/river overlays"]
    end

    subgraph Analytical["AnalysisPanel Tabs"]
        Pot["PotentialView (T1, T5) - Output vs. potential vs. demand (TWh)"]
        Scat["PlantScatter + Table (T4, T2) - Multivariate brush & lookup"]
        Comp["CountryComparison (T4, T1) - Mix & carbon intensity"]
        Plan["PhaseOutPanel (T2, T5) - Retirements, replacements & energy balance"]
    end

    Spatial <-->|"Linked hover, brush, filter, basket"| Store
    Analytical <-->|"Linked assumptions, proposals, tab"| Store
```

### 3. UI Wireframes (3 App Modes)

#### A. Exploration Mode (Default)
```text
+-----------------------------------------------------------------------------------+
| Power Plant Lens | [ComparisonBar: + DEU, BEL] | [CountrySearch] | [HowTo] | [Present]
+---------------------------------------+-------------------------------------------+
|                                       | [Potential] [Plants] [Countries] [Phase-out]
|  COUNTRY MAP / GLOBE                  +-------------------------------------------+
|  (Fossil + Renewables / Solar / Wind  |                                           |
|   / Rivers overlays)                  |  ACTIVE ANALYSIS TAB                      |
|                                       |  - Potential: TWh bars + slider controls  |
|  [o] Capacity-scaled plant circles    |  - Plants: Scatterplot + sortable table   |
|  < > Proposed replacement diamonds    |  - Countries: Mix & intensity charts      |
|                                       |  - Phase-out: Basket + proposals + gap    |
|  [Fuel Legend]  [Size Legend]         |                                           |
|  [Data-coverage notes]                |                                           |
+---------------------------------------+-------------------------------------------+
```

#### B. Compare Maps Mode (`compareMaps = true`, 1 comparison country)
```text
+-----------------------------------------------------------------------------------+
| Power Plant Lens | [ComparisonBar: DEU (x)] | [CountrySearch] | [HowTo] | [Present]
+-------------------------+-------------------------+-------------------------------+
|  COMPARISON MAP (DEU)   |  ADVISED MAP (NLD)      |  ANALYSIS PANEL               |
|  (Read-only, shared     |  (Editable: retire,     |  [Potential][Plants]          |
|   size & resource scale)|   place proposals)      |  [Countries][Phase-out]       |
+-------------------------+-------------------------+-------------------------------+
```

#### C. Presentation Mode (`presenting = true`)
```text
+-----------------------------------------------------------------------------------+
| Power Plant Lens | Compared with DEU, BEL                     | [Exit presentation]
+---------------------------------------+-------------------------------------------+
|                                       |  IMPACT OF THE PROPOSAL                   |
|  CLEAN COUNTRY MAP                    |  - Phase-out KPIs & Energy Balance        |
|  (Basket & proposed sites highlighted,|  - Renewable Potential Summary            |
|   exploratory controls hidden)        |                                           |
+---------------------------------------+-------------------------------------------+
```

### 4. Phase-Out & Replacement Planning Flowchart (Tasks 2 & 5)

```mermaid
flowchart TD
    A["Select Fossil Plants to Retire (Click Map or Table -> Basket)"] --> B["Compute Retired Capacity (MW) & Generation (TWh)"]
    B --> C["Compare Post-Plan Supply vs. 2017 Annual Demand"]
    C --> D{"Domestic Supply Gap > 0?"}
    D -->|"Yes"| E["Propose Replacements (Manual or Auto-size to 2017 Gap)"]
    D -->|"No"| H["Review Annual Energy Balance"]
    E --> F["Place Proposal on Map (Diamond Marker) or Keep Unplaced"]
    F --> G{"Exceeds Renewable Headroom?"}
    G -->|"Yes (Flagged)"| I["Adjust Assumptions (Share/Density) or Reduce/Reallocate Proposals"]
    I --> G
    G -->|"No"| H
    H --> J["Enter Presentation Mode -> Brief Government Officials"]
```
