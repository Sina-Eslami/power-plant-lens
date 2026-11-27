/**
 * Legends for the two plant encodings: hue = fuel group, area = capacity.
 *
 * The fuel legend doubles as a compact summary of the selected country
 * (capacity and share per group), so the legend is useful on its own and
 * not just a key. All 9 groups are always listed in the same fixed order
 * (fossil → nuclear → renewable), so the legend never re-orders between
 * countries; absent groups are greyed out rather than removed.
 *
 * The size legend is drawn with the SAME radius function as the map, so the
 * circles are exactly the sizes on screen.
 */
import { FUEL_GROUPS } from '../../data/fuel.js';
import { formatMw, formatPct } from '../../lib/format.js';

export function FuelLegend({ groups, totalMw }) {
  return (
    <figure className="legend">
      <figcaption className="legend-title">Fuel <span className="legend-channel">colour</span></figcaption>
      <table className="fuel-legend">
        <thead className="sr-only">
          <tr><th>Fuel group</th><th>Capacity</th><th>Share of country capacity</th></tr>
        </thead>
        <tbody>
          {FUEL_GROUPS.map((g) => {
            const s = groups?.[g.key];
            const has = s && s.plants > 0;
            return (
              <tr key={g.key} className={has ? '' : 'is-absent'}>
                <th scope="row">
                  <span className="swatch" style={{ background: g.color }} aria-hidden="true" />
                  {g.label}
                </th>
                <td>{has ? formatMw(s.mw) : '–'}</td>
                <td>{has && totalMw ? formatPct(s.mw / totalMw) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}

const SIZE_STEPS = [20000, 5000, 1000, 100];

export function SizeLegend({ radius }) {
  const LINE = 13; // min. vertical distance between labels
  const rMax = radius(SIZE_STEPS[0]);
  const cx = rMax + 2;
  const base = Math.max(rMax * 2, LINE * (SIZE_STEPS.length - 1)) + 8;
  const h = base + 2;
  // Nested circles share a baseline; labels sit at each circle's top, pushed
  // apart where small circles would make them collide.
  const items = [...SIZE_STEPS].reverse().reduce((acc, v) => {
    const r = radius(v);
    const top = base - 2 * r;
    const prev = acc[acc.length - 1];
    acc.push({ v, r, top, labelY: prev ? Math.min(top, prev.labelY - LINE) : top });
    return acc;
  }, []);
  return (
    <figure className="legend">
      <figcaption className="legend-title">Capacity <span className="legend-channel">circle area</span></figcaption>
      <svg width={190} height={h} role="img" aria-label={`Circle sizes: ${SIZE_STEPS.map((v) => formatMw(v)).join(', ')}`}>
        {items.reverse().map(({ v, r, top, labelY }) => (
          <g key={v}>
            <circle cx={cx} cy={base - r} r={r} className="size-circle" />
            <polyline points={`${cx},${top} ${cx * 2 + 8},${top} ${cx * 2 + 14},${labelY}`} className="size-leader" />
            <text x={cx * 2 + 18} y={labelY} dy="0.32em" className="size-label">
              {formatMw(v)}
            </text>
          </g>
        ))}
      </svg>
      <p className="legend-note">
        Plants under {Math.round(radius.minVisibleMw)} MW are drawn at the minimum size so they stay visible.
        Sizes are the same in every country.
      </p>
    </figure>
  );
}
