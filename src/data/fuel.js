/**
 * Fuel grouping and colour encoding: the single source of truth.
 *
 * Imported by BOTH the preprocessing script (scripts/build-data.mjs) and the
 * front end, so the grouping used to compute country totals is guaranteed to
 * be the same one used to colour plants on the map.
 *
 * WHY GROUP AT ALL?
 * The WRI Global Power Plant Database v1.3.0 has 15 distinct `primary_fuel`
 * values. Categorical colour stops being reliably distinguishable beyond
 * roughly 8 hues, so rare fuels (Petcoke: 12 plants, Wave and Tidal: 10, …)
 * are merged into semantically related groups: 8 fuel groups in total. The raw
 * value is kept per plant and shown in the tooltip, so no information is lost.
 *
 * WHY THESE COLOURS?
 * Okabe & Ito (2008), "Color Universal Design": eight colours that stay
 * distinguishable under the common forms of colour-vision deficiency.
 * The 219 plants (0.6%) with no real fuel (Storage, Cogeneration, Other) are
 * "Unclassified" in neutral grey, which is not a hue and so recedes. The colours
 * themselves are defined once in src/design/tokens.js. Assignment follows a semantic logic so the advisor's core
 * question ("where is the fossil capacity?") reads pre-attentively:
 *   - fossil fuels: black (coal) and the warm vermillion/orange pair (oil, gas)
 *   - nuclear: reddish purple, a hue of its own (neither fossil nor renewable)
 *   - renewables: the cool blues, yellow for solar, bluish green for the rest
 * Pale colours (yellow, sky blue) have low contrast against a light map, so
 * every circle is drawn with a thin dark stroke (see CountryView/plantLayer.js).
 *
 * DOCUMENTED DECISION: WASTE
 * Waste-to-energy is grouped under "Other renewables" at the team's request.
 * Caveat for the report: the IEA and the EU Renewable Energy Directive count
 * only the biodegradable fraction of municipal waste (roughly half) as
 * renewable; the rest is fossil-derived (plastics). To move it, change the
 * `raw` arrays below; nothing else needs to change.
 */

import { FUEL_PALETTE } from '../design/tokens.js';

/** @typedef {{ key: string, label: string, color: string, raw: string[], kind: 'fossil'|'nuclear'|'renewable'|'unclassified' }} FuelGroup */

/**
 * Ordered fossil → nuclear → renewable → unclassified; every legend and chart
 * uses this order. The 8 fuel groups match the 8 electricity-mix categories of
 * the OWID data (coal, oil, gas, nuclear, hydro, wind, solar, other renewables),
 * so plant-level and national views share categories AND colours.
 */
export const FUEL_GROUPS = /** @type {FuelGroup[]} */ ([
  { key: 'coal',    label: 'Coal',             raw: ['Coal', 'Petcoke'],                                 kind: 'fossil' },
  { key: 'oil',     label: 'Oil',              raw: ['Oil'],                                             kind: 'fossil' },
  { key: 'gas',     label: 'Gas',              raw: ['Gas'],                                             kind: 'fossil' },
  { key: 'nuclear', label: 'Nuclear',          raw: ['Nuclear'],                                         kind: 'nuclear' },
  { key: 'hydro',   label: 'Hydro',            raw: ['Hydro'],                                           kind: 'renewable' },
  { key: 'wind',    label: 'Wind',             raw: ['Wind'],                                            kind: 'renewable' },
  { key: 'solar',   label: 'Solar',            raw: ['Solar'],                                           kind: 'renewable' },
  { key: 'otherRe', label: 'Other renewables', raw: ['Biomass', 'Geothermal', 'Wave and Tidal', 'Waste'], kind: 'renewable' },
  // Not a fuel: storage is not a source, cogeneration is a technology (fuel unknown), "Other" is unspecified.
  { key: 'unclassified', label: 'Unclassified', raw: ['Storage', 'Cogeneration', 'Other'],              kind: 'unclassified' },
].map((g) => ({ ...g, color: FUEL_PALETTE[g.key] })));

export const FOSSIL_KEYS = FUEL_GROUPS.filter((g) => g.kind === 'fossil').map((g) => g.key);
export const RENEWABLE_KEYS = FUEL_GROUPS.filter((g) => g.kind === 'renewable').map((g) => g.key);

const RAW_TO_GROUP = new Map(FUEL_GROUPS.flatMap((g) => g.raw.map((r) => [r, g.key])));

export const FUEL_BY_KEY = new Map(FUEL_GROUPS.map((g) => [g.key, g]));

/**
 * Map a raw `primary_fuel` value to a group key.
 * Unknown values fall into "unclassified" (the build script reports them, so a new
 * dataset version can't silently mis-group plants).
 */
export function fuelGroupOf(rawFuel) {
  return RAW_TO_GROUP.get(rawFuel) ?? 'unclassified';
}

export function isKnownFuel(rawFuel) {
  return RAW_TO_GROUP.has(rawFuel);
}
