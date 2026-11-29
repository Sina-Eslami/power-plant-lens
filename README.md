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
