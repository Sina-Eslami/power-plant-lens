/**
 * build-data.mjs: preprocessing pipeline (raw CSV → compact JSON for the browser).
 *
 * Runs automatically before `npm run dev` and `npm run build` (see package.json),
 * so the generated files in public/data/ can never go stale relative to the raw
 * data, and never need to be committed. Run it on its own with `npm run data`.
 *
 * Inputs
 *   data/globalpowerplantdatabasev130/global_power_plant_database.csv  (WRI GPPD v1.3.0)
 *   data/owid_energy.csv                                                (Our World in Data energy data)
 *   data/WB_GWA.csv                                                     (World Bank Data360 / Global Wind Atlas: offshore wind potential, GW)
 *   data/derived/renewables/*.json      solar/wind resource layers made by scripts/renewables/build_renewables.py
 *                                       (committed: the raw rasters are 0.4 + 14 GB and not in git)
 *   node_modules/world-atlas/countries-50m.json                         (Natural Earth via world-atlas)
 *
 * Outputs (public/data/)
 *   world.topo.json     country geometry, ids rewritten to ISO 3166-1 alpha-3
 *   countries.json      one summary per country (plant count, MW, MW per fuel group, …)
 *   plants/<ISO3>.json  one record per plant, only the fields the UI needs;
 *                       loaded on demand so the globe never downloads all ~35k plants
 *   owid-fossil-share.json  fossil share of electricity per country per year (globe choropleth)
 *   owid/<ISO3>.json    the OWID columns the tasks need, per country, 2000 onward (loaded on demand)
 *   renewables/<ISO3>.json  solar + wind resource grids and yield tables (copied; loaded on demand)
 *   meta.json           dataset-level facts used by legends and coverage notes
 *   match-report.json   every country that did not match cleanly between the two sources
 *
 * Why 50m geometry and not 110m: the 110m file drops small states that DO have
 * plants in the database (Singapore, Bahrain, Mauritius, Saint Lucia, Cabo Verde).
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { csvParse } from 'd3-dsv';
import { geoArea, geoCentroid, geoContains, range as d3range } from 'd3';
import { feature as topoFeature } from 'topojson-client';
import { topology } from 'topojson-server';
import { FUEL_GROUPS, FOSSIL_KEYS, fuelGroupOf, isKnownFuel } from '../src/data/fuel.js';
import { REFERENCE_YEAR, generationForTotals } from '../src/data/derive.js';
import { buildRivers } from './build-rivers.mjs';

const require = createRequire(import.meta.url);
const isoCountries = require('i18n-iso-countries');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSV_PATH = path.join(ROOT, 'data/globalpowerplantdatabasev130/global_power_plant_database.csv');
const OWID_PATH = path.join(ROOT, 'data/owid_energy.csv');
const GWA_PATH = path.join(ROOT, 'data/WB_GWA.csv');
const RENEWABLES_DIR = path.join(ROOT, 'data/derived/renewables');
/** OWID trends are shown from 2000 onward (README T5: ~96% complete from then). */
const OWID_FIRST_YEAR = 2000;
const ATLAS_PATH = require.resolve('world-atlas/countries-50m.json');
const OUT_DIR = path.join(ROOT, 'public/data');

/**
 * world-atlas features that carry no ISO numeric id, matched by their Natural
 * Earth name. Kosovo has no ISO 3166 code; the GPPD uses the non-standard "KOS".
 */
const NAME_OVERRIDES = { Kosovo: 'KOS' };

/**
 * Display-name fixes for GPPD `country_long` values. Kept minimal: one typo and
 * two countries whose official English names changed (the old names stay
 * searchable as aliases in src/components/CountrySearch/aliases.js).
 */
const DISPLAY_NAMES = {
  CIV: "Côte d'Ivoire", // GPPD: "Cote DIvoire"
  SWZ: 'Eswatini',      // GPPD: "Swaziland" (renamed 2018)
  MKD: 'North Macedonia', // GPPD: "Macedonia" (renamed 2019)
};

const round = (x, digits) => {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
};
const num = (v, digits) => (v == null || v.trim() === '' ? null : round(+v, digits));
const polygonsOf = (geom) =>
  !geom ? [] : geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];

// ---------------------------------------------------------------------------
// 1. Plants
// ---------------------------------------------------------------------------
const rows = csvParse(fs.readFileSync(CSV_PATH, 'utf8'));
const unknownFuels = {};
/** @type {Map<string, {name: string, plants: any[]}>} */
const byCountry = new Map();

for (const r of rows) {
  if (!isKnownFuel(r.primary_fuel)) unknownFuels[r.primary_fuel] = (unknownFuels[r.primary_fuel] ?? 0) + 1;

  // commissioning_year: ~50% missing; kept as null (the UI says "unknown",
  // never a guess). Some values are fractional because WRI weights them by
  // unit capacity; we round for display and flag that it is a weighted value.
  let year = null;
  let yearWeighted = false;
  if (r.commissioning_year.trim() !== '') {
    const y = +r.commissioning_year;
    year = Math.round(y);
    yearWeighted = Math.abs(y - year) > 1e-6;
  }

  const plant = {
    id: r.gppd_idnr,
    name: r.name,
    lat: round(+r.latitude, 4), // 4 decimals ≈ 11 m, well below on-screen precision
    lon: round(+r.longitude, 4),
    mw: round(+r.capacity_mw, 3),
    fuel: r.primary_fuel, // raw value, shown in tooltip
    group: fuelGroupOf(r.primary_fuel),
    year,
    owner: r.owner.trim() || null,
    // 2017 generation (GWh), reported and estimated stored SEPARATELY (Rule 4);
    // provenance is resolved in src/data/derive.js, never merged here.
    genR: num(r[`generation_gwh_${REFERENCE_YEAR}`], 1),
    genE: num(r[`estimated_generation_gwh_${REFERENCE_YEAR}`], 1),
  };
  if (yearWeighted) plant.yearWeighted = true;
  // Secondary fuels: shows whether a plant could switch fuel (T2, T4).
  const alt = [r.other_fuel1, r.other_fuel2, r.other_fuel3].map((f) => f.trim()).filter(Boolean);
  if (alt.length) plant.alt = alt;

  if (!byCountry.has(r.country)) byCountry.set(r.country, { name: r.country_long, plants: [] });
  byCountry.get(r.country).plants.push(plant);
}

// ---------------------------------------------------------------------------
// 1b. Site resource per plant (sampled from the full-resolution atlases by the
//     Python step): sitePv = PVOUT kWh/kWp/yr, siteCf = wind CF (IEC2, 100 m).
//     Missing = null (e.g. solar north of 65°N), never 0.
// ---------------------------------------------------------------------------
const sitesPath = path.join(RENEWABLES_DIR, 'plant-sites.json');
const hasRenewables = fs.existsSync(sitesPath);
if (hasRenewables) {
  const sites = JSON.parse(fs.readFileSync(sitesPath, 'utf8'));
  for (const c of byCountry.values()) {
    for (const p of c.plants) {
      const [pv, cf] = sites[p.id] ?? [null, null];
      p.sitePv = pv;
      p.siteCf = cf;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Geometry: rewrite world-atlas ids (ISO numeric) to ISO alpha-3
// ---------------------------------------------------------------------------
const atlas = JSON.parse(fs.readFileSync(ATLAS_PATH, 'utf8'));
const features = topoFeature(atlas, atlas.objects.countries).features;
const report = {
  source: { plants: path.relative(ROOT, CSV_PATH), geometry: 'world-atlas@2 countries-50m (Natural Earth)' },
  matchedByIsoNumeric: 0,
  matchedByName: [],
  mergedSameCode: [],
  splitFromHost: [],
  sharedWithHost: [],
  gppdCountriesWithoutGeometry: [],
  geometryWithoutIsoCode: [],
  geometryWithoutPlants: [],
  unknownFuelValues: unknownFuels,
};

for (const f of features) {
  const alpha3 = f.id ? isoCountries.numericToAlpha3(f.id) : undefined;
  const name = f.properties.name;
  if (alpha3) {
    f.id = alpha3;
    report.matchedByIsoNumeric++;
  } else if (NAME_OVERRIDES[name]) {
    f.id = NAME_OVERRIDES[name];
    report.matchedByName.push({ iso3: f.id, featureName: name });
  } else {
    // Non-ISO entities (Somaliland, N. Cyprus, …) get a clearly synthetic id
    // so they can still be hovered ("no data") but never collide with ISO codes.
    f.id = '_' + name.toUpperCase().replace(/[^A-Z]+/g, '_');
    report.geometryWithoutIsoCode.push({ featureName: name, assignedId: f.id });
  }
}

// Natural Earth can give two map units the same ISO code (e.g. "Ashmore and
// Cartier Is." also carries Australia's 036). Merge them into one feature so
// every ISO3 code maps to exactly one shape.
for (let i = features.length - 1; i >= 0; i--) {
  const f = features[i];
  const first = features.find((g) => g.id === f.id);
  if (first === f) continue;
  first.geometry = { type: 'MultiPolygon', coordinates: [...polygonsOf(first.geometry), ...polygonsOf(f.geometry)] };
  report.mergedSameCode.push({ iso3: f.id, kept: first.properties.name, merged: f.properties.name });
  features.splice(i, 1);
}

// ---------------------------------------------------------------------------
// 3. GPPD countries that have no geometry of their own (e.g. French Guiana is
//    part of France's MultiPolygon in Natural Earth). For each polygon that
//    contains this country's plants:
//      - no host plants inside → MOVE the polygon to a new feature;
//      - host plants inside too → the source data codes the same territory
//        under two countries (GPPD lists French Guiana plants under both FRA
//        and GUF). We then COPY the polygon into a separate `territories`
//        layer: the globe keeps it as part of the host, and the country view
//        of the territory still gets a proper outline. Nothing is merged or
//        re-coded; the overlap is reported.
// ---------------------------------------------------------------------------
const featureById = new Map(features.map((f) => [f.id, f]));
const territories = [];
for (const [iso3, c] of byCountry) {
  if (featureById.has(iso3)) continue;
  const moved = [];
  const copied = [];
  for (const host of features) {
    const hostPlants = byCountry.get(host.id)?.plants ?? [];
    const keep = [];
    for (const poly of polygonsOf(host.geometry)) {
      const g = { type: 'Polygon', coordinates: poly };
      const inside = (p) => geoContains(g, [p.lon, p.lat]);
      const mine = c.plants.filter(inside).length;
      const theirs = mine ? hostPlants.filter(inside).length : 0;
      if (mine && !theirs) {
        moved.push(poly);
        report.splitFromHost.push({ iso3, host: host.id, plantsInside: mine });
        continue;
      }
      if (mine && theirs) {
        copied.push(poly);
        report.sharedWithHost.push({ iso3, host: host.id, plantsInside: mine, hostPlantsInside: theirs });
      }
      keep.push(poly);
    }
    host.geometry = { type: 'MultiPolygon', coordinates: keep };
  }
  const make = (coords) => ({ type: 'Feature', id: iso3, properties: { name: c.name }, geometry: { type: 'MultiPolygon', coordinates: coords } });
  if (moved.length) {
    const f = make(moved);
    features.push(f);
    featureById.set(iso3, f);
  } else if (copied.length) {
    const f = make(copied);
    territories.push(f);
    featureById.set(iso3, f);
  } else {
    // Still unmatched: the country view falls back to a map fitted to the plants.
    report.gppdCountriesWithoutGeometry.push({ iso3, name: c.name, plants: c.plants.length });
  }
}
const onGlobe = new Set(features.map((f) => f.id));

// ---------------------------------------------------------------------------
// 3b. OWID energy data (country level)
//   Rule 1: join on ISO3 (WRI `country` = OWID `iso_code`).
//   Rule 2: keep only rows with a valid 3-letter iso_code. This drops every
//           aggregate ("World", "Europe", "High-income countries", …), which
//           have an empty code, and also Kosovo, which OWID lists WITHOUT a
//           code; KOS is therefore the one WRI country with no OWID match and
//           is reported in meta.json / match-report.json.
// Only the columns the task analysis names are kept, from 2000 onward.
// ---------------------------------------------------------------------------
const OWID_COLUMNS = {
  fossilShare: 'fossil_fuels_electricity_share_pct',
  coalShare: 'coal_electricity_share_pct',
  oilShare: 'oil_electricity_share_pct',
  gasShare: 'gas_electricity_share_pct',
  nuclearShare: 'nuclear_electricity_share_pct',
  hydroShare: 'hydro_electricity_share_pct',
  windShare: 'wind_electricity_share_pct',
  solarShare: 'solar_electricity_share_pct',
  otherReShare: 'other_renewables_including_bioenergy_electricity_share_pct',
  renewablesShare: 'renewables_electricity_share_pct',
  carbonIntensity: 'electricity_carbon_intensity_gco2eq_per_kwh',
  demandTwh: 'electricity_demand_twh',
  demandPerCapitaKwh: 'electricity_demand_per_capita_kwh',
  generationTwh: 'electricity_generation_twh',
  emissionsMt: 'electricity_emissions_mtco2eq',
  netImportsTwh: 'electricity_net_imports_twh',
  netImportsShareOfDemand: 'electricity_net_imports_share_of_demand_pct',
  lowCarbonTwh: 'low_carbon_electricity_twh',
  renewablesTwh: 'renewables_electricity_twh',
  coalTwh: 'coal_electricity_twh',
  oilTwh: 'oil_electricity_twh',
  gasTwh: 'gas_electricity_twh',
  nuclearTwh: 'nuclear_electricity_twh',
  hydroTwh: 'hydro_electricity_twh',
  windTwh: 'wind_electricity_twh',
  solarTwh: 'solar_electricity_twh',
  otherReTwh: 'other_renewables_including_bioenergy_electricity_twh',
  fossilEnergyChangePct: 'fossil_fuels_energy_annual_change_pct',
  renewablesEnergyChangePct: 'renewables_energy_annual_change_pct',
  gdp: 'gdp',
  population: 'population',
};
const owidRows = csvParse(fs.readFileSync(OWID_PATH, 'utf8'));
const owidAggregatesDropped = new Set();
/** @type {Map<string, {name: string, rows: Map<number, any>}>} */
const owidByIso = new Map();
for (const r of owidRows) {
  if (!/^[A-Z]{3}$/.test(r.iso_code)) {
    owidAggregatesDropped.add(r.country);
    continue;
  }
  const year = +r.year;
  if (year < OWID_FIRST_YEAR) continue;
  if (!owidByIso.has(r.iso_code)) owidByIso.set(r.iso_code, { name: r.country, rows: new Map() });
  owidByIso.get(r.iso_code).rows.set(year, r);
}
const owidLastYearAny = Math.max(...[...owidByIso.values()].flatMap((c) => [...c.rows.keys()]));
const OWID_YEARS = d3range(OWID_FIRST_YEAR, owidLastYearAny + 1);
// Last year in which most countries have a fossil share (the newest year is partial).
const fossilCount = (y) => [...owidByIso.values()].filter((c) => (c.rows.get(y)?.fossil_fuels_electricity_share_pct ?? '') !== '').length;
const maxFossilCount = Math.max(...OWID_YEARS.map(fossilCount));
const owidLastYear = Math.max(...OWID_YEARS.filter((y) => fossilCount(y) >= 0.9 * maxFossilCount));
const owidNum = (v) => (v == null || v === '' ? null : round(+v, Math.abs(+v) >= 1e6 ? 0 : 3));
const carbonIntensityOf = (iso3) =>
  owidNum(owidByIso.get(iso3)?.rows.get(REFERENCE_YEAR)?.[OWID_COLUMNS.carbonIntensity]);
report.owid = {
  source: path.relative(ROOT, OWID_PATH),
  countriesWithValidIso: owidByIso.size,
  rowsWithoutValidIsoDropped: owidAggregatesDropped.size,
  wriCountriesWithoutOwid: [...byCountry.keys()].filter((k) => !owidByIso.has(k)).map((iso3) => ({ iso3, name: byCountry.get(iso3).name })),
  years: [OWID_FIRST_YEAR, owidLastYear],
  latestYearInFileButPartial: owidLastYearAny > owidLastYear ? owidLastYearAny : null,
};

// ---------------------------------------------------------------------------
// 3c. Offshore wind technical potential (World Bank Data360, GWA, 2019, GW).
//   Only the country's own Exclusive Economic Zone (EEZ) counts. Joint regime
//   areas, overlapping claims and protected zones are shared or disputed;
//   adding them would double count across countries, so they are only reported.
//   Missing values (OBS_STATUS "O") stay null. A country with no rows at all
//   has no sea zone in the data (e.g. landlocked): "no offshore potential".
// ---------------------------------------------------------------------------
const offshore = new Map();
const offshoreOtherZones = [];
for (const r of csvParse(fs.readFileSync(GWA_PATH, 'utf8').replace(/^\uFEFF/, ''))) {
  const kind = r.INDICATOR === 'WB_GWA_POT_FIX_FND' ? 'fixedGw' : r.INDICATOR === 'WB_GWA_POT_FLT_FND' ? 'floatingGw' : null;
  if (!kind) continue;
  const value = r.OBS_STATUS === 'O' || r.OBS_VALUE === '' ? null : +r.OBS_VALUE;
  if (r.COMP_BREAKDOWN_1 !== 'WB_GWA_EEZ') {
    offshoreOtherZones.push({ iso3: r.REF_AREA, zone: r.COMP_BREAKDOWN_1.replace('WB_GWA_', ''), indicator: kind, gw: value, label: r.COMMENT_TS });
    continue;
  }
  if (!offshore.has(r.REF_AREA)) offshore.set(r.REF_AREA, { fixedGw: null, floatingGw: null, year: +r.TIME_PERIOD });
  offshore.get(r.REF_AREA)[kind] = value == null ? null : round(value, 2);
}
report.offshore = {
  source: path.relative(ROOT, GWA_PATH),
  countriesWithEez: offshore.size,
  missingValues: [...offshore].flatMap(([iso3, o]) => ['fixedGw', 'floatingGw'].filter((k) => o[k] == null).map((k) => `${iso3} ${k}`)),
  otherZonesNotAdded: offshoreOtherZones,
};

// ---------------------------------------------------------------------------
// 4. Country summaries
// ---------------------------------------------------------------------------
/** Centre used by the globe's "rotate to country" animation: the centroid of
 *  the largest polygon, so e.g. the USA centres on the contiguous states
 *  rather than somewhere pulled toward Alaska. */
function centerOf(f, plants) {
  const polys = polygonsOf(f?.geometry);
  if (polys.length) {
    let best = null;
    let bestArea = -1;
    for (const poly of polys) {
      const g = { type: 'Polygon', coordinates: poly };
      const a = geoArea(g);
      if (a > bestArea) [best, bestArea] = [g, a];
    }
    return geoCentroid(best).map((v) => round(v, 3));
  }
  if (plants?.length) return geoCentroid({ type: 'MultiPoint', coordinates: plants.map((p) => [p.lon, p.lat]) }).map((v) => round(v, 3));
  return null;
}

const countries = [];
for (const [iso3, c] of byCountry) {
  const groups = Object.fromEntries(FUEL_GROUPS.map((g) => [g.key, { plants: 0, mw: 0 }]));
  let mw = 0;
  let yearKnown = 0;
  let ownerKnown = 0;
  let mwYearUnknown = 0;
  const gen = { reported: 0, estimated: 0, missing: 0 }; // 2017 GWh by provenance, + count of plants without any value
  for (const p of c.plants) {
    groups[p.group].plants++;
    groups[p.group].mw += p.mw;
    mw += p.mw;
    if (p.year !== null) yearKnown++;
    else mwYearUnknown += p.mw;
    if (p.owner) ownerKnown++;
    const g = generationForTotals(p); // capacity factor > 100% capped at capacity × 8,760 h (D61)
    if (g.source) gen[g.source] += g.gwh;
    else gen.missing++;
  }
  gen.reported = round(gen.reported, 1);
  gen.estimated = round(gen.estimated, 1);
  for (const g of Object.values(groups)) g.mw = round(g.mw, 1);
  countries.push({
    iso3,
    name: DISPLAY_NAMES[iso3] ?? c.name,
    sourceName: c.name,
    plants: c.plants.length,
    mw: round(mw, 1),
    groups,
    fossilMw: round(FOSSIL_KEYS.reduce((sum, k) => sum + groups[k].mw, 0), 1),
    yearKnown,
    mwYearUnknown: round(mwYearUnknown, 1),
    ownerKnown,
    gen2017: gen,
    hasOwid: owidByIso.has(iso3),
    carbonIntensity: carbonIntensityOf(iso3),
    // null = no sea zone in the World Bank data ("no offshore potential"), not missing data.
    offshore: offshore.get(iso3) ?? null,
    hasRenewables: hasRenewables && fs.existsSync(path.join(RENEWABLES_DIR, `${iso3}.json`)),
    hasGeometry: featureById.has(iso3),
    onGlobe: onGlobe.has(iso3), // false → only reachable via search
    center: centerOf(featureById.get(iso3), c.plants),
  });
}
// Geometry-only countries: listed so the globe and search can show "no data".
for (const f of features) {
  if (byCountry.has(f.id)) continue;
  report.geometryWithoutPlants.push({ id: f.id, name: f.properties.name });
  countries.push({ iso3: f.id, name: f.properties.name, sourceName: null, plants: 0, mw: 0, fossilMw: 0, groups: null, yearKnown: 0, mwYearUnknown: 0, ownerKnown: 0, gen2017: null, hasOwid: owidByIso.has(f.id), carbonIntensity: carbonIntensityOf(f.id), offshore: offshore.get(f.id) ?? null, hasRenewables: hasRenewables && fs.existsSync(path.join(RENEWABLES_DIR, `${f.id}.json`)), hasGeometry: true, onGlobe: true, center: centerOf(f) });
}
countries.sort((a, b) => a.name.localeCompare(b.name, 'en'));

// ---------------------------------------------------------------------------
// 5. Write outputs
// ---------------------------------------------------------------------------
fs.rmSync(OUT_DIR, { recursive: true, force: true }); // generated folder only
fs.mkdirSync(path.join(OUT_DIR, 'plants'), { recursive: true });
const write = (rel, obj) => fs.writeFileSync(path.join(OUT_DIR, rel), JSON.stringify(obj));

for (const f of [...features, ...territories]) f.properties = { name: f.properties.name };
const fc = (fs_) => ({ type: 'FeatureCollection', features: fs_ });
write('world.topo.json', topology({ countries: fc(features), territories: fc(territories) }, 1e5));
write('countries.json', countries);
for (const [iso3, c] of byCountry) {
  // Sorted large → small: the renderer draws in this order so small plants end
  // up on top and are never hidden beneath large ones.
  write(`plants/${iso3}.json`, c.plants.sort((a, b) => b.mw - a.mw));
}

// OWID: one small file for the globe (all countries, one column, all years),
// one file per country with every kept column (loaded on demand by later views).
fs.mkdirSync(path.join(OUT_DIR, 'owid'), { recursive: true });
const fossilShare = {};
for (const [iso3, c] of owidByIso) {
  const series = { iso3, owidName: c.name, years: OWID_YEARS };
  for (const [key, col] of Object.entries(OWID_COLUMNS)) series[key] = OWID_YEARS.map((y) => owidNum(c.rows.get(y)?.[col]));
  write(`owid/${iso3}.json`, series);
  fossilShare[iso3] = series.fossilShare;
}
write('owid-fossil-share.json', { years: OWID_YEARS, column: OWID_COLUMNS.fossilShare, values: fossilShare });

// Renewable-resource layers: copied as-is (already compact; one file per country).
if (hasRenewables) {
  fs.mkdirSync(path.join(OUT_DIR, 'renewables'), { recursive: true });
  for (const f of fs.readdirSync(RENEWABLES_DIR)) {
    if (/^[A-Z_]+\.json$/.test(f)) fs.copyFileSync(path.join(RENEWABLES_DIR, f), path.join(OUT_DIR, 'renewables', f));
  }
}
const renewablesIndex = hasRenewables ? JSON.parse(fs.readFileSync(path.join(RENEWABLES_DIR, 'index.json'), 'utf8')) : null;
const riverCountries = buildRivers(path.join(ROOT, 'data/HydroRIVERS_v10'), [...featureById.values()], path.join(OUT_DIR, 'rivers'));
if (riverCountries) console.log(`[data] HydroRIVERS overlays for ${riverCountries.length} countries and territories`);

const all = [...byCountry.values()].flatMap((c) => c.plants);
write('meta.json', {
  dataset: 'Global Power Plant Database',
  publisher: 'World Resources Institute (WRI)',
  version: '1.3.0',
  releaseDate: '2021-06-02',
  license: 'CC BY 4.0',
  url: 'https://datasets.wri.org/dataset/globalpowerplantdatabase',
  // Stated in the dataset README; not something we computed.
  coverageNote: 'Grid-scale plants (≥ 1 MW) only; the database covers about 72% of world generating capacity (WRI).',
  plants: all.length,
  countries: byCountry.size,
  totalMw: round(all.reduce((s, p) => s + p.mw, 0), 1),
  maxPlantMw: Math.max(...all.map((p) => p.mw)),
  minPlantMw: Math.min(...all.map((p) => p.mw)),
  referenceYear: REFERENCE_YEAR,
  plantsYearUnknown: all.filter((p) => p.year === null).length,
  riverCountries,
  owid: {
    dataset: 'Energy dataset',
    publisher: 'Our World in Data',
    license: 'CC BY 4.0',
    url: 'https://github.com/owid/energy-data',
    firstYear: OWID_FIRST_YEAR,
    lastYear: owidLastYear,
    wriCountriesWithoutOwid: report.owid.wriCountriesWithoutOwid.map((c) => c.iso3),
  },
  renewables: renewablesIndex && {
    // Citation texts copied verbatim from the atlases' Terms of Use pages
    // (globalsolaratlas.info/support/terms-of-use, amended 2019-09-11;
    //  globalwindatlas.info/en/about/TermsOfUse, amended 2025-05-01).
    solar: {
      dataset: 'Global Solar Atlas 2.0, PVOUT (long-term average, kWh/kWp)',
      short: 'Global Solar Atlas 2.0 (Solargis / World Bank Group, ESMAP)',
      attribution: 'Data obtained from the “Global Solar Atlas 2.0, a free, web-based application is developed and operated by the company Solargis s.r.o. on behalf of the World Bank Group, utilizing Solargis data, with funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalsolaratlas.info',
      license: 'CC BY 4.0, with a mandatory mediation/arbitration addition (see the Terms of Use)',
      url: 'https://globalsolaratlas.info',
      file: renewablesIndex.resources.solar.file,
    },
    wind: {
      dataset: 'Global Wind Atlas 4.0, capacity factor IEC class 2, 100 m',
      short: 'Global Wind Atlas 4.0 (DTU / World Bank Group, ESMAP)',
      attribution: 'Data obtained from the Global Wind Atlas version 4.0, a free, web-based application developed, owned and operated by the Technical University of Denmark (DTU). The Global Wind Atlas version 4.0 is released in partnership with the World Bank Group, utilizing data provided by Vortex, using funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalwindatlas.info',
      reference: 'Davis, N. N. et al. (2023). The Global Wind Atlas: A high-resolution dataset of climatologies and associated web-based application. Bulletin of the American Meteorological Society 104(8), E1507–E1525. https://doi.org/10.1175/BAMS-D-21-0075.1',
      license: 'CC BY 4.0',
      url: 'https://globalwindatlas.info',
      file: renewablesIndex.resources.wind.file,
    },
    offshore: {
      dataset: 'World Bank Data360: Global Wind Atlas offshore technical potential (2019, GW, EEZ)',
      license: 'CC BY 4.0',
      url: 'https://data360.worldbank.org',
    },
    partialCoverage: renewablesIndex.partialCoverage,
    noCoverage: renewablesIndex.noCoverage,
    plantsWithoutSiteValue: renewablesIndex.plantsWithoutSiteValue,
  },
});
report.geometryWithoutPlants.sort((a, b) => a.name.localeCompare(b.name));
write('match-report.json', report);

// ---------------------------------------------------------------------------
// 6. Console summary (the examiners / teammates see this on every `npm run dev`)
// ---------------------------------------------------------------------------
const log = (...a) => console.log('[data]', ...a);
log(`${all.length} plants in ${byCountry.size} countries → public/data/`);
log(`geometry matched by ISO numeric code: ${report.matchedByIsoNumeric} features`);
for (const m of report.matchedByName) log(`matched by name: ${m.featureName} → ${m.iso3}`);
for (const m of report.mergedSameCode) log(`merged "${m.merged}" into ${m.iso3} (${m.kept}): same ISO code`);
for (const s of report.splitFromHost) log(`split ${s.iso3} out of ${s.host} geometry`);
for (const s of report.sharedWithHost)
  log(`${s.iso3} shares a polygon with ${s.host}: the source lists ${s.plantsInside} plants there as ${s.iso3} and ${s.hostPlantsInside} as ${s.host} (kept as-is; ${s.iso3} outline added as a territory layer)`);
for (const g of report.gppdCountriesWithoutGeometry) log(`WARNING no geometry for ${g.iso3} ${g.name} (${g.plants} plants)`);
log(`geometry without ISO code: ${report.geometryWithoutIsoCode.map((g) => g.featureName).join(', ') || 'none'}`);
log(`countries/territories on the map without plant data: ${report.geometryWithoutPlants.length}`);
log(`OWID: ${owidByIso.size} countries with a valid ISO3 code kept, ${owidAggregatesDropped.size} aggregates/uncoded entities dropped, years ${OWID_FIRST_YEAR}–${owidLastYear}` + (report.owid.latestYearInFileButPartial ? ` (${report.owid.latestYearInFileButPartial} is partial and not offered)` : ''));
for (const c of report.owid.wriCountriesWithoutOwid) log(`OWID: no data for WRI country ${c.iso3} ${c.name} (OWID lists it without an ISO code)`);
log(hasRenewables
  ? `renewables: resource layers for ${fs.readdirSync(path.join(OUT_DIR, 'renewables')).length} countries; site values merged into plants`
  : 'WARNING renewables: data/derived/renewables/ not found; solar/wind views will be empty (run scripts/renewables/build_renewables.py)');
log(`offshore wind: EEZ potential for ${offshore.size} countries; ${report.offshore.missingValues.length} missing values kept missing; ${offshoreOtherZones.length} JRA/OC/PZ rows reported, not added`);
if (Object.keys(unknownFuels).length) log('WARNING unknown fuel values (grouped as "other"):', unknownFuels);
