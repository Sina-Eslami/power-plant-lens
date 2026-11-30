/**
 * Plant attributes the explorer can put on x, y, size or colour (T2, T4).
 * One definition per attribute: label, accessor, data type and scale, so every
 * channel treats an attribute the same way.
 *
 *   type 'q'  quantitative (sequential); 'c' categorical (fuel group)
 *   scale     'log' where the attribute is heavily skewed (capacity: 1–22,500 MW)
 *   domain    fixed domain where the attribute has natural bounds (CF 0–1)
 * Missing values return null: they are placed in labelled "unknown" strips on
 * the axes and drawn as grey rings for colour, never dropped and never 0.
 */
import * as d3 from 'd3';
import { FUEL_GROUPS } from '../../data/fuel.js';
import { capacityFactor, plantAge, REFERENCE_YEAR } from '../../data/derive.js';

const pct = (v) => `${Math.round(v * 100)}%`;

export const ATTRS = {
  year: { label: 'Commissioning year', short: 'Year', type: 'q', scale: 'linear', get: (p) => p.year, fmt: d3.format('d') },
  age: { label: `Age in ${REFERENCE_YEAR} (years)`, short: 'Age', type: 'q', scale: 'linear', get: (p) => plantAge(p), fmt: d3.format('d') },
  mw: { label: 'Capacity (MW, log scale)', short: 'Capacity', type: 'q', scale: 'log', get: (p) => Math.max(0.1, p.mw), fmt: d3.format(',') },
  cf: {
    label: `Capacity factor ${REFERENCE_YEAR}`, short: 'Cap. factor', type: 'q', scale: 'linear', domain: [0, 1],
    // Values outside [0, 1] are impossible: kept, drawn at the edge with a × (see isFlagged).
    get: (p) => capacityFactor(p)?.value ?? null, fmt: pct,
  },
  sitePv: { label: 'Site solar yield (PVOUT, kWh/kWp/yr)', short: 'Site solar', type: 'q', scale: 'linear', get: (p) => p.sitePv ?? null, fmt: d3.format(',') },
  siteCf: { label: 'Site wind capacity factor (IEC 2, 100 m)', short: 'Site wind', type: 'q', scale: 'linear', domain: [0, 1], get: (p) => p.siteCf ?? null, fmt: pct },
  fuel: { label: 'Fuel', short: 'Fuel', type: 'c', get: (p) => p.group },
};

export const AXIS_OPTIONS = ['year', 'age', 'mw', 'cf', 'sitePv', 'siteCf', 'fuel'];
export const SIZE_OPTIONS = ['none', 'mw', 'cf', 'sitePv', 'siteCf', 'age'];
export const COLOR_OPTIONS = ['fuel', 'cf', 'sitePv', 'siteCf', 'age', 'year'];

/** Capacity factor outside [0, 1]: flagged wherever CF is shown. */
export const isFlagged = (p) => !!capacityFactor(p)?.outOfRange;
export const isEstimated = (p) => capacityFactor(p)?.source === 'estimated';

/**
 * A positional scale for one attribute over the given pixel range.
 * Categorical (fuel): a band per fuel group present, with jitter inside the band.
 */
export function positionScale(key, plants, range, { reverse = false } = {}) {
  const a = ATTRS[key];
  const r = reverse ? [range[1], range[0]] : range;
  if (a.type === 'c') {
    const present = new Set(plants.map(a.get));
    const domain = FUEL_GROUPS.map((g) => g.key).filter((k) => present.has(k));
    const band = d3.scaleBand().domain(domain).range(r).paddingInner(0.15).paddingOuter(0.05);
    const pos = (v, j) => band(v) + band.bandwidth() * (0.15 + 0.7 * j);
    return { kind: 'band', band, pos, axisScale: band };
  }
  const vals = plants.map(a.get).filter((v) => v != null && Number.isFinite(v));
  let domain = a.domain ?? d3.extent(vals);
  if (!vals.length) domain = [0, 1];
  if (domain[0] === domain[1]) domain = [domain[0] - 1, domain[1] + 1];
  const s = (a.scale === 'log' ? d3.scaleLog() : d3.scaleLinear()).domain(domain).range(r).nice();
  const [d0, d1] = s.domain();
  // Clamp to the domain (impossible CFs sit at the edge, flagged with a ×).
  const pos = (v) => s(Math.min(Math.max(v, Math.min(d0, d1)), Math.max(d0, d1)));
  return { kind: 'q', scale: s, pos, axisScale: s };
}

/** Axis generator matching positionScale. */
export function axisFor(key, scale, orient, length) {
  const a = ATTRS[key];
  const ax = orient === 'bottom' ? d3.axisBottom(scale.axisScale) : d3.axisLeft(scale.axisScale);
  if (a.type === 'c') return ax.tickFormat((k) => FUEL_GROUPS.find((g) => g.key === k)?.label ?? k).tickSizeOuter(0);
  if (a.scale === 'log') {
    const ticks = scale.scale.ticks().filter((t) => Math.abs(Math.log10(t) % 1) < 1e-9);
    return ax.tickValues(ticks).tickFormat(d3.format(',')).tickSizeOuter(0);
  }
  return ax.ticks(Math.max(2, Math.floor(length / 70))).tickFormat(a.fmt).tickSizeOuter(0);
}
