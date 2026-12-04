/**
 * Derived plant metrics, defined once and shared by the preprocessing script
 * and every view (README "Shared Data Engineering Rules" 3 and 4).
 *
 * REFERENCE YEAR 2017: the most complete year for plant-level generation in the
 * GPPD (reported generation is missing for 72.81% of plants; with WRI's
 * modelled estimates as fallback, 4.41%).
 */
export const REFERENCE_YEAR = 2017;

/**
 * 2017 generation with its provenance (Rule 4). Reported values win; WRI's
 * modelled estimate is the fallback and is always labelled as such.
 * @returns {{ gwh: number|null, source: 'reported'|'estimated'|null }}
 */
export function generation2017(p) {
  if (p.genR != null) return { gwh: p.genR, source: 'reported' };
  if (p.genE != null) return { gwh: p.genE, source: 'estimated' };
  return { gwh: null, source: null };
}

/**
 * 2017 generation as used in every TOTAL (basket, coverage, shares): a value
 * above capacity × 8,760 h (capacity factor > 100%) is physically impossible
 * and is capped at that maximum (D61). The table and tooltip keep showing the
 * recorded value with its warning badge.
 * @returns {{ gwh: number|null, source: 'reported'|'estimated'|null, capped: boolean }}
 */
export function generationForTotals(p) {
  const g = generation2017(p);
  const max = p.mw > 0 ? p.mw * 8.76 : null;
  if (g.gwh == null || max == null || g.gwh <= max) return { ...g, capped: false };
  return { ...g, gwh: max, capped: true };
}

/**
 * capacity_factor_2017 = generation_gwh_2017 / (capacity_mw × 8.76).
 * Values outside [0, 1] are physically impossible (200 plants, mostly negative
 * reported generation = net consumption of e.g. pumped storage, or reporting
 * errors). They are flagged, never clipped or hidden.
 */
export function capacityFactor(p) {
  const { gwh, source } = generation2017(p);
  if (gwh == null || !(p.mw > 0)) return null;
  const value = gwh / (p.mw * 8.76);
  return { value, source, outOfRange: value < 0 || value > 1 };
}

/** Age at the reference year; null when the commissioning year is unknown (Rule 3: never 0). */
export function plantAge(p) {
  return p.year == null ? null : REFERENCE_YEAR - p.year;
}
