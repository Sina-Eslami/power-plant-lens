/**
 * Renewable potential calculator (T1, T5). Pure functions, shared by the
 * potential view, the map highlight and the phase-out plan check, so all three
 * always use the same numbers.
 *
 * Every result is an ESTIMATE that depends on the user's assumptions:
 *   s  usable land share   (which part of the land could host solar / wind)
 *   ρ  capacity density    (MW installed per km² of that land)
 *   CF offshore capacity factor
 * "Best land first": s selects the highest-yield share of the land, read from
 * the yield table (area per yield bin, best first) made by the Python step.
 *
 *   Solar   E = Σ A·s·ρ · PVOUT_daily · 365 · 1e-6       TWh/yr
 *   Onshore E = Σ A·s·ρ · CF · 8,760 · 1e-6              TWh/yr
 *   Offshore E = GW(EEZ; fixed [+ floating]) · CF · 8,760 / 1,000   TWh/yr
 */

/**
 * Defaults and their sources. s has no citable default: it is a policy /
 * land-use choice, so it is a clearly labelled placeholder.
 */
export const DEFAULTS = {
  solar: { share: 0.01, density: 86 },
  wind: { share: 0.05, density: 3 },
  offshore: { cf: 0.42, floating: false },
};

export const SOURCES = {
  solarDensity:
    'Bolinger & Bolinger (2022), Land Requirements for Utility-Scale PV, IEEE J. Photovoltaics 12(2): median 0.35 MWdc/acre for fixed-tilt PV built in 2019 (≈ 86 MW/km², total plant area).',
  windDensity:
    'Denholm et al. (2009), Land-Use Requirements of Modern Wind Power Plants in the United States, NREL/TP-6A2-45834: total project area ≈ 34.5 ha/MW (≈ 3 MW/km²).',
  offshoreCf:
    'IRENA (2025), Renewable Power Generation Costs in 2024: global weighted-average capacity factor of newly commissioned offshore wind 42%.',
  share: 'No published default: the usable share of land is a land-use and policy choice for each country. Set it here (as % or km²).',
};

export const RANGES = {
  solarShare: [0.001, 0.1, 0.001],
  solarDensity: [20, 150, 1],
  windShare: [0.005, 0.3, 0.005],
  windDensity: [1, 10, 0.1],
  offshoreCf: [0.25, 0.6, 0.01],
};

const PER_YEAR = { solar: 365, wind: 8760 }; // daily kWh/kWp → yearly; CF → full-load hours

/**
 * Best-land-first potential for one resource.
 * @param record  { table: [[value, km2], …] best first, validKm2 }
 * @returns { twh, gw, areaKm2, threshold } threshold = lowest yield still in use (for the map highlight)
 */
export function landPotential(record, kind, { share, density }) {
  if (!record || !record.table?.length) return null;
  const target = share * record.validKm2;
  let area = 0;
  let twh = 0;
  let threshold = null;
  for (const [value, km2] of record.table) {
    if (area >= target) break;
    const a = Math.min(km2, target - area);
    area += a;
    twh += a * density * value * PER_YEAR[kind] * 1e-6;
    threshold = value;
  }
  return { twh, gw: (area * density) / 1000, areaKm2: area, threshold };
}

/**
 * Offshore potential from World Bank EEZ GW. Returns:
 *   null                         no sea zone in the data ("no offshore potential")
 *   { missing: true, … }         a needed value is missing (kept missing, never 0)
 *   { twh, gw, … }
 */
export function offshorePotential(offshore, { cf, floating }) {
  if (!offshore) return null;
  const parts = [offshore.fixedGw, ...(floating ? [offshore.floatingGw] : [])];
  if (parts.some((v) => v == null)) return { missing: true, fixedGw: offshore.fixedGw, floatingGw: offshore.floatingGw };
  const gw = parts.reduce((s, v) => s + v, 0);
  return { gw, twh: (gw * cf * 8760) / 1000 };
}

/** All three resources at once (what every view needs). */
export function computePotential(renewables, offshore, a) {
  return {
    solar: landPotential(renewables?.solar, 'solar', a.solar),
    wind: landPotential(renewables?.wind, 'wind', a.wind),
    offshore: offshorePotential(offshore, a.offshore),
  };
}

// ---------------------------------------------------------------------------
// New build (the phase-out plan's replacement scenario), separate from the
// potential above: potential = the CEILING on available land; new build = what
// the plan actually adds. Default: nothing new.
//   solar, wind  km² of new land, filled best land first (same yield table)
//   offshore     GW of new offshore capacity (≤ EEZ potential)
// New generation is capped at the REMAINING potential (potential − current
// generation), so a country that already uses more than the estimated
// potential cannot get "new" generation out of thin air.
// ---------------------------------------------------------------------------
export const NO_NEW_BUILD = { solar: 0, wind: 0, offshore: 0 };

/** Energy from `km2` of the best land (best first), capped at `remainingTwh`. */
export function newLandGeneration(record, kind, km2, density, remainingTwh) {
  if (!record || !km2 || km2 <= 0) return { twh: 0, gw: 0, km2: 0, threshold: null, capped: false };
  const r = landPotential(record, kind, { share: Math.min(1, km2 / record.validKm2), density });
  const capped = remainingTwh != null && r.twh > remainingTwh;
  const twh = capped ? Math.max(0, remainingTwh) : r.twh;
  return { twh, gw: capped && r.twh > 0 ? (r.gw * twh) / r.twh : r.gw, km2: r.areaKm2, threshold: r.threshold, capped };
}

/**
 * The plan's new generation per resource (TWh/yr) plus the land it uses.
 * @param current  { solar, wind } current generation (TWh, OWID reference year); wind = all wind
 */
export function computeNewBuild(renewables, offshore, a, nb, potential, current) {
  const remSolar = potential.solar ? potential.solar.twh - (current.solar ?? 0) : 0;
  // OWID reports onshore + offshore wind together; cap onshore against all current wind (conservative).
  const remWind = potential.wind ? potential.wind.twh - (current.wind ?? 0) : 0;
  const solar = newLandGeneration(renewables?.solar, 'solar', nb.solar, a.solar.density, remSolar);
  const wind = newLandGeneration(renewables?.wind, 'wind', nb.wind, a.wind.density, remWind);
  let off = { twh: 0, gw: 0, capped: false };
  const maxGw = potential.offshore && !potential.offshore.missing ? potential.offshore.gw : 0;
  if (nb.offshore > 0 && maxGw > 0) {
    const gw = Math.min(nb.offshore, maxGw);
    off = { gw, twh: (gw * a.offshore.cf * 8760) / 1000, capped: nb.offshore > maxGw };
  }
  return { solar, wind, offshore: off, total: solar.twh + wind.twh + off.twh, remaining: { solar: remSolar, wind: remWind, offshoreGw: maxGw } };
}

/**
 * Electricity shares before and after the plan (reference year, annual energy).
 * Assumptions, stated in the UI: total generation stays at the reference-year
 * level; the basket's generation is removed; new renewables first replace it,
 * any surplus displaces remaining fossil generation; any shortfall is shown as
 * "not replaced" (imports, remaining plants, storage or demand reduction).
 */
export function sharesAfterPlan(owidAt, basketByKind, newTwh) {
  const G = owidAt('generationTwh');
  const R = owidAt('renewablesTwh');
  const F = owidAt('fossilTwh') ?? ['coalTwh', 'oilTwh', 'gasTwh'].reduce((s, k) => s + (owidAt(k) ?? 0), 0);
  if (!G || R == null) return null;
  const removed = basketByKind.fossil + basketByKind.renewable + basketByKind.other;
  const R2 = Math.max(0, R - basketByKind.renewable) + newTwh;
  const surplus = Math.max(0, newTwh - removed);
  const F2 = Math.max(0, F - basketByKind.fossil - surplus);
  const shortfall = Math.max(0, removed - newTwh);
  return {
    generation: G,
    before: { renewables: R / G, fossil: F / G },
    after: { renewables: Math.min(1, R2 / G), fossil: F2 / G, notReplaced: shortfall / G },
    shortfallTwh: shortfall,
    surplusTwh: Math.max(0, surplus - (F - basketByKind.fossil)),
  };
}
