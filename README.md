# power-plant-lens
Data visualizations and dashboards supporting consultancy on transitioning fossil fuel power plants to renewable energy.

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