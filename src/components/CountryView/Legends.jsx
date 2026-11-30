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
import { formatInt, formatMw, formatPct } from '../../lib/format.js';

const KIND_LABEL = { fossil: 'Fossil', nuclear: 'Nuclear', renewable: 'Renewable', unclassified: 'Not a fuel' };

/**
 * Each row is a toggle button (aria-pressed): click to hide/show that fuel
 * group on the map. Rows are grouped fossil / nuclear / renewable, so the
 * fossil–renewable split is stated in words as well as in colour.
 */
export function FuelLegend({ groups, totalMw, hidden = [], onToggle }) {
  let lastKind = null;
  return (
    <figure className="legend">
      <figcaption className="legend-title">
        Fuel <span className="legend-channel">colour{onToggle ? ' · click to filter' : ''}</span>
      </figcaption>
      <table className="fuel-legend">
        <thead className="sr-only">
          <tr><th>Fuel group (toggle to show or hide)</th><th>Capacity</th><th>Share of country capacity</th></tr>
        </thead>
        <tbody>
          {FUEL_GROUPS.map((g) => {
            const s = groups?.[g.key];
            const has = s && s.plants > 0;
            const isHidden = hidden.includes(g.key);
            const kindRow = g.kind !== lastKind;
            lastKind = g.kind;
            return (
              <tr key={g.key} className={[has ? '' : 'is-absent', isHidden ? 'is-hidden' : '', kindRow ? 'is-kind-start' : ''].join(' ')}>
                <th scope="row">
                  {kindRow && <span className="fuel-kind">{KIND_LABEL[g.kind]}</span>}
                  {onToggle ? (
                    <button
                      type="button"
                      className="fuel-toggle"
                      aria-pressed={!isHidden}
                      aria-label={`${g.label}: ${isHidden ? 'hidden' : 'shown'} on the map`}
                      onClick={() => onToggle(g.key)}
                    >
                      <span className="swatch" style={{ background: isHidden ? 'transparent' : g.color, borderColor: g.color }} aria-hidden="true" />
                      {g.label}
                    </button>
                  ) : (
                    <span className="fuel-toggle is-static">
                      <span className="swatch" style={{ background: isHidden ? 'transparent' : g.color, borderColor: g.color }} aria-hidden="true" />
                      {g.label}
                    </span>
                  )}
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

/** Filled vs hollow marker = commissioning year known vs unknown (README Rule 3). */
export function AgeLegend({ country }) {
  if (!country.plants) return null;
  const unknown = country.plants - country.yearKnown;
  return (
    <figure className="legend">
      <figcaption className="legend-title">
        Commissioning year <span className="legend-channel">fill</span>
      </figcaption>
      <ul className="age-legend">
        <li>
          <svg width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6" className="age-known" /></svg>
          Known ({formatInt(country.yearKnown)})
        </li>
        <li>
          <svg width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="5.3" className="age-unknown" /></svg>
          Unknown ({formatInt(unknown)})
        </li>
      </ul>
      <p className="legend-note">
        Age is unknown for {formatPct(country.mw ? country.mwYearUnknown / country.mw : 0)} of this country’s capacity. Those plants are
        kept in every total and never treated as new.
      </p>
    </figure>
  );
}

const NICE_MW = [20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

/** Up to 4 round capacities that fit this country's scale, from its largest plant down. */
function sizeSteps(radius, maxMw) {
  const valid = NICE_MW.filter((v) => v <= maxMw && radius(v) >= 3);
  return [valid[0], valid[2], valid[4], valid[6]].filter((v) => v != null);
}

export function SizeLegend({ radius, maxMw, countryName, plants = [] }) {
  const LINE = 13; // min. vertical distance between labels
  const steps = sizeSteps(radius, maxMw);
  if (!steps.length) return null;
  const rMax = radius(steps[0]);
  const cx = rMax + 2;
  const base = Math.max(rMax * 2, LINE * (steps.length - 1)) + 8;
  const h = base + 2;
  // Nested circles share a baseline; labels sit at each circle's top, pushed
  // apart where small circles would make them collide.
  const items = [...steps].reverse().reduce((acc, v) => {
    const r = radius(v);
    const top = base - 2 * r;
    const prev = acc[acc.length - 1];
    acc.push({ v, r, top, labelY: prev ? Math.min(top, prev.labelY - LINE) : top });
    return acc;
  }, []);
  const toScale = plants.length ? plants.filter((p) => p.mw >= radius.minVisibleMw).length / plants.length : null;
  return (
    <figure className="legend">
      <figcaption className="legend-title">Capacity <span className="legend-channel">circle area</span></figcaption>
      <svg width={190} height={h} role="img" aria-label={`Circle sizes: ${steps.map((v) => formatMw(v)).join(', ')}`}>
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
        Scaled to {countryName}’s largest plant ({formatMw(maxMw)}): compare sizes within this country only.
        {' '}Plants under {formatMw(radius.minVisibleMw)} are drawn at the minimum size
        {toScale != null && ` (${formatPct(1 - toScale)} of plants)`}.
      </p>
    </figure>
  );
}

/**
 * Resource background legend: 6 classes over THIS country's range, in real
 * units (kWh/kWp/yr for solar, capacity factor % for wind).
 */
export function ResourceLegend({ resource }) {
  const { key, ramp, breaks, record } = resource;
  const fmt = key === 'solar' ? (v) => formatInt(v * 365) : (v) => `${Math.round(v * 100)}%`;
  const partial = record.insideKm2 > 0 && record.validKm2 / record.insideKm2 < 0.99;
  return (
    <figure className="legend resource-legend">
      <figcaption className="legend-title">
        {key === 'solar' ? 'Solar resource' : 'Wind resource'} <span className="legend-channel">background colour</span>
      </figcaption>
      <div className="resource-ramp" aria-hidden="true">
        {ramp.map((c) => <span key={c} style={{ background: c }} />)}
      </div>
      <div className="resource-ticks">
        <span>{fmt(breaks.lo)}</span>
        <span>{key === 'solar' ? 'kWh/kWp/yr' : 'capacity factor'}</span>
        <span>{fmt(breaks.hi)}</span>
      </div>
      {resource.used && (
        <p className="legend-note">
          <span className="resource-inuse is-potential" aria-hidden="true" />
          Potential land (Potential tab): best {formatPct(resource.used.areaKm2 / record.validKm2)} ({formatInt(resource.used.areaKm2)} km²).
        </p>
      )}
      {resource.newUsed && (
        <p className="legend-note">
          <span className="resource-inuse" aria-hidden="true" />
          New build in the plan: {formatInt(resource.newUsed.km2)} km².
        </p>
      )}
      {partial && (
        <p className="legend-note">
          <span className="resource-nodata" aria-hidden="true" />
          No data for {formatPct(1 - record.validKm2 / record.insideKm2)} of the land
          {key === 'solar' ? ' (the atlas stops at 65°N)' : ''}.
        </p>
      )}
      <p className="legend-note">
        Scaled to this country’s range. {key === 'solar'
          ? 'PV output of a standard fixed-tilt system. Source: Global Solar Atlas 2.0 (Solargis / World Bank, ESMAP).'
          : 'Capacity factor of an IEC class 2 turbine at 100 m. Source: Global Wind Atlas 4.0 (DTU / World Bank, ESMAP).'}
      </p>
    </figure>
  );
}
