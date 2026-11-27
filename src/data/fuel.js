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
 * roughly 8–9 hues, so rare fuels (Petcoke: 12 plants, Wave and Tidal: 10,
 * Cogeneration: 41, …) are merged into semantically related groups. The raw
 * value is kept per plant and shown in the tooltip, so no information is lost.
 *
 * WHY THESE COLOURS?
 * Okabe & Ito (2008), "Color Universal Design": eight colours that stay
 * distinguishable under the common forms of colour-vision deficiency.
 * A ninth, neutral grey is used for the residual "Other" group, so it
 * visually recedes. Assignment follows a semantic logic so the advisor's core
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

/** @typedef {{ key: string, label: string, color: string, raw: string[], kind: 'fossil'|'nuclear'|'renewable'|'other' }} FuelGroup */

/** Ordered fossil → nuclear → renewable → other; legends use this order. */
export const FUEL_GROUPS = /** @type {FuelGroup[]} */ ([
  { key: 'coal',    label: 'Coal',             color: '#000000', raw: ['Coal', 'Petcoke'],                        kind: 'fossil' },
  { key: 'oil',     label: 'Oil',              color: '#D55E00', raw: ['Oil'],                                    kind: 'fossil' },
  { key: 'gas',     label: 'Gas',              color: '#E69F00', raw: ['Gas'],                                    kind: 'fossil' },
  { key: 'nuclear', label: 'Nuclear',          color: '#CC79A7', raw: ['Nuclear'],                                kind: 'nuclear' },
  { key: 'hydro',   label: 'Hydro',            color: '#0072B2', raw: ['Hydro'],                                  kind: 'renewable' },
  { key: 'wind',    label: 'Wind',             color: '#56B4E9', raw: ['Wind'],                                   kind: 'renewable' },
  { key: 'solar',   label: 'Solar',            color: '#F0E442', raw: ['Solar'],                                  kind: 'renewable' },
  { key: 'otherRe', label: 'Other renewables', color: '#009E73', raw: ['Biomass', 'Geothermal', 'Wave and Tidal', 'Waste'], kind: 'renewable' },
  { key: 'other',   label: 'Other / storage',  color: '#9A9A9A', raw: ['Storage', 'Cogeneration', 'Other'],       kind: 'other' },
]);

const RAW_TO_GROUP = new Map(FUEL_GROUPS.flatMap((g) => g.raw.map((r) => [r, g.key])));

export const FUEL_BY_KEY = new Map(FUEL_GROUPS.map((g) => [g.key, g]));

/**
 * Map a raw `primary_fuel` value to a group key.
 * Unknown values fall into "other" (the build script reports them, so a new
 * dataset version can't silently mis-group plants).
 */
export function fuelGroupOf(rawFuel) {
  return RAW_TO_GROUP.get(rawFuel) ?? 'other';
}

export function isKnownFuel(rawFuel) {
  return RAW_TO_GROUP.has(rawFuel);
}
