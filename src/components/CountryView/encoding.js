/**
 * Visual encodings of the country view, defined once and shared by the
 * map, the legends and (later) any other view that draws plants.
 *
 * SIZE: circle AREA ∝ capacity (d3.scaleSqrt). We judge circles by area, so
 * mapping capacity to radius would make a 1,000 MW plant look 4× (not 2×) as
 * big as a 500 MW one.
 *
 * DOMAIN = THE ADVISED COUNTRY (0 to its largest plant), since Step 6. Until
 * then the domain was global (0–22,500 MW, Three Gorges) for cross-country
 * comparability; but the median plant is only 16.8 MW, so with a global scale
 * 84% of all plants fell below the minimum radius and area no longer encoded
 * capacity for most plants. The tool now advises ONE country (other countries
 * are reference only), so sizes only need to compare WITHIN a country. Result:
 * in the median country 100% of plants are drawn to scale, and in 158 of 167
 * countries at least half (NLD 73%, POL 70%, DEU 50%, ESP 92%; USA 36% and
 * CHN 36%, which have thousands of plants under ~20–70 MW).
 * Cost: a circle of a given size means different MW in different countries;
 * the size legend is recomputed per country and says so.
 *
 * RADII 1.25–22 px (was 1.75–28 with the global scale): the per-country
 * domain makes large plants much bigger in most countries, so the maximum was
 * reduced to limit overlap (Ruhr area at 28 px); the min/max ratio, and thus
 * the share of plants drawn to scale, stays about the same.
 * MINIMUM RADIUS: smaller plants are drawn at R_MIN so they stay
 * visible and hoverable (slight overstatement, stated in the legend). Hollow
 * markers (unknown age) get at least 2.25 px, the smallest ring with a visible
 * hole (plantLayer.js).
 *
 * HUE: fuel group (src/data/fuel.js). Hue is the strongest channel for
 * categorical data and is not confused with size.
 */
import { scaleSqrt } from 'd3';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { FUEL_PALETTE } from '../../design/tokens.js';

export const R_MAX = 22;
export const R_MIN = 1.25;

export function makeRadius(maxMw) {
  const scale = scaleSqrt().domain([0, maxMw]).range([0, R_MAX]);
  const radius = (mw) => Math.max(R_MIN, scale(mw));
  radius.scale = scale;
  /** Capacity below which plants are drawn at the minimum radius. */
  radius.minVisibleMw = scale.invert(R_MIN);
  return radius;
}

export const fuelColor = (groupKey) => FUEL_BY_KEY.get(groupKey)?.color ?? FUEL_PALETTE.unclassified;
