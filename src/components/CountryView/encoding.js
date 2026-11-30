/**
 * Visual encodings of the country view, defined once and shared by the
 * map, the legends and (later) any other view that draws plants.
 *
 * SIZE: circle AREA ∝ capacity (d3.scaleSqrt). We judge circles by area, so
 * mapping capacity to radius would make a 1,000 MW plant look 4× (not 2×) as
 * big as a 500 MW one. The domain is GLOBAL (0 to the largest plant in the
 * whole database, Three Gorges at 22,500 MW), not per country: a circle of a
 * given size means the same capacity in every country, which the comparison
 * views of the next milestone rely on, and the size legend never changes.
 *
 * MINIMUM RADIUS: plants below ~180 MW would be under 2.5 px; they are drawn at
 * R_MIN instead. 2.5 px (raised from 1.75 px in M1) is the smallest radius at
 * which a HOLLOW ring (unknown age) is still distinguishable from a filled dot. That slightly overstates the
 * smallest plants, a trade-off we accept so they stay visible and hoverable.
 * The size legend states this.
 *
 * HUE: fuel group (src/data/fuel.js). Hue is the strongest channel for
 * categorical data and is not confused with size.
 */
import { scaleSqrt } from 'd3';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { FUEL_PALETTE } from '../../design/tokens.js';

export const R_MAX = 28;
export const R_MIN = 2.5;

export function makeRadius(maxMw) {
  const scale = scaleSqrt().domain([0, maxMw]).range([0, R_MAX]);
  const radius = (mw) => Math.max(R_MIN, scale(mw));
  radius.scale = scale;
  /** Capacity below which plants are drawn at the minimum radius. */
  radius.minVisibleMw = scale.invert(R_MIN);
  return radius;
}

export const fuelColor = (groupKey) => FUEL_BY_KEY.get(groupKey)?.color ?? FUEL_PALETTE.unclassified;
