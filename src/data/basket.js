/**
 * Phase-out basket summary (T2 live impact readout, T5 system balance).
 * Pure functions: the same numbers feed the exploration panel and the
 * presentation view, so the two can never disagree.
 *
 * Nothing here is a projection or a ranking: every figure is a sum of recorded
 * (or WRI-estimated, and labelled as such) 2017 values. No CO₂ offset is
 * computed: that needs emission factors per fuel that are not in our data.
 */
import { FUEL_GROUPS, FOSSIL_KEYS } from './fuel.js';
import { generationForTotals, REFERENCE_YEAR } from './derive.js';

const at = (series, key, year) => {
  if (!series) return null;
  const i = series.years.indexOf(year);
  return i < 0 ? null : series[key]?.[i] ?? null;
};

/**
 * @param plants   the basket's plants in this country (full plant records)
 * @param country  countries.json entry
 * @param owid     OWID series of this country (or null)
 */
export function summarizeBasket(plants, country, owid) {
  const year = REFERENCE_YEAR;
  const fossil = plants.filter((p) => FOSSIL_KEYS.includes(p.group));
  const sum = (list, f) => list.reduce((s, p) => s + (f(p) ?? 0), 0);
  const gen = { reported: 0, estimated: 0, missing: 0, capped: 0 };
  for (const p of plants) {
    const g = generationForTotals(p);
    if (g.source) gen[g.source] += g.gwh;
    else gen.missing++;
    if (g.capped) gen.capped++;
  }
  const fossilGwh = sum(fossil, (p) => generationForTotals(p).gwh);
  // Sanity check against the national reference (D61): basket TWh per fossil fuel vs. OWID's national TWh for that fuel.
  const byFuel = FOSSIL_KEYS.map((key) => {
    const list = fossil.filter((p) => p.group === key);
    return { key, label: FUEL_GROUPS.find((g) => g.key === key).label, basketTwh: sum(list, (p) => generationForTotals(p).gwh) / 1000, nationalTwh: at(owid, `${key}Twh`, year) };
  }).filter((f) => f.basketTwh > 0);
  const overNational = byFuel.filter((f) => f.nationalTwh != null && f.basketTwh > f.nationalTwh * 1.005);
  const owidFossilTwh = ['coalTwh', 'oilTwh', 'gasTwh'].reduce((s, k) => s + (at(owid, k, year) ?? 0), 0) || null;
  const retiredByGroup = Object.fromEntries(FUEL_GROUPS.map((g) => [g.key, 0]));
  for (const p of plants) retiredByGroup[p.group] += p.mw;

  return {
    year,
    count: plants.length,
    mw: sum(plants, (p) => p.mw),
    fossilMw: sum(fossil, (p) => p.mw),
    nonFossilCount: plants.length - fossil.length,
    /** Share of the country's fossil capacity in the database (WRI). */
    shareOfFossilCapacity: country.fossilMw ? sum(fossil, (p) => p.mw) / country.fossilMw : null,
    gen, // GWh 2017 by provenance
    /** Share of national fossil generation (OWID coal+oil+gas TWh) that the basket's fossil plants produced in 2017. */
    shareOfFossilGeneration: owidFossilTwh ? fossilGwh / 1000 / owidFossilTwh : null,
    shareOfDemand: at(owid, 'demandTwh', year) ? (gen.reported + gen.estimated) / 1000 / at(owid, 'demandTwh', year) : null,
    byFuel,
    overNational,
    remaining: FUEL_GROUPS.map((g) => {
      const total = country.groups?.[g.key]?.mw ?? 0;
      return { ...g, total, retired: retiredByGroup[g.key], remaining: total - retiredByGroup[g.key] };
    }).filter((r) => r.total > 0),
  };
}

/**
 * Database coverage (README T5 `wri_coverage_ratio`): summed plant generation
 * in 2017 vs. OWID national generation in 2017.
 */
export function coverage(country, owid) {
  const national = at(owid, 'generationTwh', REFERENCE_YEAR);
  if (!country.gen2017 || !national) return null;
  const reported = country.gen2017.reported / 1000;
  const estimated = country.gen2017.estimated / 1000;
  return { national, reported, estimated, ratio: (reported + estimated) / national, reportedRatio: reported / national };
}

/** National electricity balance for one year (OWID), TWh. */
export function systemBalance(owid, year = REFERENCE_YEAR) {
  if (!owid) return null;
  const bySource = FUEL_GROUPS.filter((g) => g.kind !== 'unclassified').map((g) => ({ ...g, twh: at(owid, `${g.key}Twh`, year) ?? 0 }));
  const generation = at(owid, 'generationTwh', year);
  const demand = at(owid, 'demandTwh', year);
  if (generation == null && demand == null) return null;
  return { year, bySource, generation, demand, netImports: at(owid, 'netImportsTwh', year), netImportsShare: at(owid, 'netImportsShareOfDemand', year) };
}
