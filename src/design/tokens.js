/**
 * Design tokens, JavaScript side.
 *
 * Two kinds of tokens live in this project:
 *   - UI tokens (neutrals, the single accent, type, spacing, motion) are CSS
 *     custom properties in tokens.css; D3 code reads them with readTokens().
 *   - DATA colours (the fuel palette and the sequential ramp for the globe) are
 *     defined HERE, once, because they are needed by code that never sees a
 *     stylesheet (the Node preprocessing script imports the fuel grouping) and
 *     by canvas/SVG drawing code. applyDataTokens() mirrors them to CSS custom
 *     properties (--fuel-coal, --seq-1, …) at start-up, so CSS can use them too.
 * Every view takes its colours from here: one fuel → colour mapping everywhere.
 */

/**
 * Fuel palette: Okabe & Ito (2008), "Color Universal Design", the 8 colours
 * that stay distinguishable under the common colour-vision deficiencies.
 * Exactly 8 fuel groups, one Okabe–Ito colour each, assigned so that the
 * fossil/renewable split reads at a glance:
 *   fossil      black (coal), vermillion (oil), orange (gas)   → dark / warm
 *   nuclear     reddish purple                                  → its own hue
 *   renewables  blue (hydro), sky blue (wind), yellow (solar),
 *               bluish green (other renewables)                 → cool + solar
 * `unclassified` is NOT a fuel group: it is a neutral grey for the 0.6% of
 * plants whose primary_fuel is Storage, Cogeneration or Other, so it recedes.
 */
export const FUEL_PALETTE = {
  coal: '#000000',
  oil: '#D55E00',
  gas: '#E69F00',
  nuclear: '#CC79A7',
  hydro: '#0072B2',
  wind: '#56B4E9',
  solar: '#F0E442',
  otherRe: '#009E73',
  unclassified: '#9A9A9A',
};

/**
 * Sequential single-hue ramp for the globe choropleth (fossil share of
 * electricity), 5 classes of 20 percentage points, light → dark = low → high.
 * Low-chroma warm grey on purpose: lightness carries the ordered value
 * (luminance is the effective channel for ordered data), while the low
 * saturation keeps it from being read as one of the fuel hues above or as the
 * indigo selection accent. Neighbouring steps differ by ≥ 10 L* units.
 */
export const SEQ_RAMP = ['#ebe3d3', '#d2c2a5', '#ae987a', '#857055', '#574934'];

/**
 * Resource backgrounds under the plant map (solar PVOUT, wind CF): 6 classes
 * each, light = low, dark = high, in hues NO fuel uses (DESIGN_LOG D55):
 *   wind   grey → muted teal-grey   (HCL h 195, C ≤ 14, L* 97 → 68)
 *   solar  grey → muted purple-grey (HCL h 305, C ≤ 20, L* 97 → 70)
 * Light tints only, so the saturated, stroked plant symbols stay the strongest
 * marks: the background is context, not the message. Earlier versions used a
 * yellow–orange–red solar ramp (D45), which hid solar, gas and oil plants.
 */
export const RESOURCE_RAMP = ['#f2f8f7', '#dce8e8', '#c7d9d8', '#b2cac9', '#9cbcba', '#87adac'];
export const SOLAR_RAMP = ['#f8f6fa', '#eae5f0', '#ddd5e6', '#d0c4dc', '#c2b4d3', '#b5a5c9'];
export const RESOURCE_RAMPS = { solar: SOLAR_RAMP, wind: RESOURCE_RAMP };

/** Mirror the data colours to CSS custom properties (called once in main.jsx). */
export function applyDataTokens(root = document.documentElement) {
  for (const [key, color] of Object.entries(FUEL_PALETTE)) root.style.setProperty(`--fuel-${key}`, color);
  SEQ_RAMP.forEach((color, i) => root.style.setProperty(`--seq-${i + 1}`, color));
  RESOURCE_RAMP.forEach((color, i) => root.style.setProperty(`--res-${i + 1}`, color));
  SOLAR_RAMP.forEach((color, i) => root.style.setProperty(`--sol-${i + 1}`, color));
}

/**
 * Read UI tokens (CSS custom properties) from JavaScript, so D3 drawings on
 * <canvas> use the same values as the stylesheet instead of duplicating them.
 */
export function readTokens(names, el = document.documentElement) {
  const style = getComputedStyle(el);
  return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(`--${n}`).trim()]));
}
