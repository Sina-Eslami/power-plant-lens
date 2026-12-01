/**
 * Phase-out PLAN model (D69): retirements (the basket) + proposed new plants.
 * Pure functions shared by the Phase-out tab, the Potential tab and the map.
 *
 *   proposal generation  E = MW × CF × 8,760 h / 1e6           TWh/yr
 *   retired generation   2017 per plant: reported, else WRI estimate
 *                        (capped at 100% CF, D61); missing = flagged, not 0
 *   national after       G_2017 − retired + proposed            TWh
 * The CF of a proposal is ALWAYS the one the user entered; the site's
 * resource value is never substituted (the scenario tests the assumption).
 */
import { FUEL_BY_KEY } from './fuel.js';
import { generationForTotals } from './derive.js';

/**
 * Technologies a proposal can use. `fuel` = fuel group (its colour on the map
 * and in charts); `resource` = the Potential-tab ceiling it is checked against
 * (null: no ceiling in our data). `cf` = the pre-filled assumption, always editable.
 */
export const TECHNOLOGIES = [
  { key: 'solar', label: 'Solar PV', fuel: 'solar', resource: 'solar', offshore: false, cf: 0.12 },
  { key: 'onshore', label: 'Onshore wind', fuel: 'wind', resource: 'wind', offshore: false, cf: 0.3 },
  { key: 'offshore', label: 'Offshore wind', fuel: 'wind', resource: 'offshore', offshore: true, cf: 0.42 },
  { key: 'hydro', label: 'Hydro', fuel: 'hydro', resource: null, offshore: false, cf: 0.4 },
  { key: 'otherRe', label: 'Other renewables (bio, geothermal)', fuel: 'otherRe', resource: null, offshore: false, cf: 0.6 },
  { key: 'nuclear', label: 'Nuclear', fuel: 'nuclear', resource: null, offshore: false, cf: 0.9 },
  { key: 'gas', label: 'Gas', fuel: 'gas', resource: null, offshore: false, cf: 0.5 },
];
export const TECH_BY_KEY = new Map(TECHNOLOGIES.map((t) => [t.key, t]));

export const proposalTwh = (p) => (p.mw * p.cf * 8760) / 1e6;
export const techColor = (key) => FUEL_BY_KEY.get(TECH_BY_KEY.get(key).fuel).color;

/** Proposed TWh/yr per Potential-tab resource ('solar' | 'wind' | 'offshore'). */
export function proposedByResource(proposals) {
  const out = { solar: 0, wind: 0, offshore: 0 };
  for (const p of proposals) {
    const r = TECH_BY_KEY.get(p.tech).resource;
    if (r) out[r] += proposalTwh(p);
  }
  return out;
}

/**
 * Headroom = estimated ceiling − 2017 generation, per resource. OWID reports
 * onshore + offshore wind together, so all current wind counts against onshore
 * (conservative, as in D46). Proposals above the headroom are FLAGGED, kept.
 * @param potential computePotential() result; current { solar, wind } TWh 2017
 */
export function headroom(potential, current, proposals) {
  const prop = proposedByResource(proposals);
  const row = (ceiling, now, proposed) => {
    if (ceiling == null) return { ceiling: null, now, room: null, proposed, exceeds: false };
    const room = ceiling - (now ?? 0);
    return { ceiling, now, room, proposed, exceeds: proposed > 0 && proposed > room };
  };
  const off = potential.offshore && !potential.offshore.missing ? potential.offshore.twh : null;
  return {
    solar: row(potential.solar?.twh ?? null, current.solar, prop.solar),
    wind: row(potential.wind?.twh ?? null, current.wind, prop.wind),
    offshore: row(off, null, prop.offshore),
  };
}

/**
 * Plan balance for one country, 2017 baseline.
 * @param retired  plant records retired in this country
 * @param owidAt   (key) => 2017 OWID value
 */
export function planBalance(retired, proposals, owidAt) {
  const lost = { reported: 0, estimated: 0, missing: 0, capped: 0, byKind: { fossil: 0, renewable: 0, other: 0 } };
  for (const p of retired) {
    const g = generationForTotals(p);
    if (!g.source) {
      lost.missing++;
      continue;
    }
    lost[g.source] += g.gwh / 1000;
    if (g.capped) lost.capped++;
    const kind = FUEL_BY_KEY.get(p.group).kind;
    lost.byKind[kind === 'fossil' || kind === 'renewable' ? kind : 'other'] += g.gwh / 1000;
  }
  const lostTwh = lost.reported + lost.estimated;
  const added = { mw: 0, twh: 0, byKind: { fossil: 0, renewable: 0, other: 0 }, byTech: {} };
  for (const p of proposals) {
    const twh = proposalTwh(p);
    added.mw += p.mw;
    added.twh += twh;
    added.byTech[p.tech] = (added.byTech[p.tech] ?? 0) + twh;
    const kind = FUEL_BY_KEY.get(TECH_BY_KEY.get(p.tech).fuel).kind;
    added.byKind[kind === 'fossil' || kind === 'renewable' ? kind : 'other'] += twh;
  }
  const G = owidAt('generationTwh');
  const R = owidAt('renewablesTwh');
  const F = owidAt('fossilTwh') ?? ['coalTwh', 'oilTwh', 'gasTwh'].reduce((s, k) => s + (owidAt(k) ?? 0), 0);
  const after = G == null ? null : Math.max(0, G - lostTwh + added.twh);
  // Shares: of the supply still needed. A shortfall must be met by something (imports,
  // remaining plants, storage), so it stays in the denominator: max(before, after).
  const basis = G == null ? null : Math.max(G, after);
  return {
    retiredMw: retired.reduce((s, p) => s + p.mw, 0),
    lost,
    lostTwh,
    added,
    net: added.twh - lostTwh, // > 0 surplus, < 0 shortfall
    generation: { before: G, after },
    renewablesShare: G && R != null ? { before: R / G, after: Math.max(0, R - lost.byKind.renewable + added.byKind.renewable) / basis } : null,
    fossilShare: G && F != null ? { before: F / G, after: Math.max(0, F - lost.byKind.fossil + added.byKind.fossil) / basis } : null,
    gapShare: G ? Math.max(0, G - after) / basis : null, // supply not covered by the plan
  };
}
