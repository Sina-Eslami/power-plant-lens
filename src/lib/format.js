/** Number and text formatting shared by all views (one place = consistent labels). */
import { format } from 'd3';

const int = format(',.0f');
const oneDecimal = format(',.1f');

/** Capacity in MW: whole numbers from 10 MW up, one decimal below that. */
export const formatMw = (mw) => `${mw >= 10 ? int(mw) : oneDecimal(mw)} MW`;
export const formatInt = (n) => int(n);
/** Energy given in GWh, shown in TWh with one decimal. */
export const formatTwh = (gwh) => `${oneDecimal(gwh / 1000)} TWh`;
export const formatPct = format('.0%');

/** "19.6°N 155.5°W": used to label detached areas without inventing a place name. */
export function formatLonLat([lon, lat]) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${ns} ${Math.abs(lon).toFixed(1)}°${ew}`;
}

export const plural = (n, one, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
