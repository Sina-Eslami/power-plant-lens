/**
 * Sortable plant detail table: the complement of the scatter plot (T4, T2).
 * The scatter plot shows the distribution; the table gives exact values and a
 * precise ranking by any attribute (lookup and sort, which a plot can't do),
 * and it is the keyboard / screen-reader route to the same plants.
 * Rows = brushed plants, or all visible plants when nothing is brushed.
 * Hovering a row highlights the plant in the scatter plot and on the map.
 */
import { useMemo, useState } from 'react';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { capacityFactor, plantAge } from '../../data/derive.js';
import { formatInt, formatPct } from '../../lib/format.js';

const MAX_ROWS = 200;
const COLUMNS = [
  { key: 'name', label: 'Plant', value: (p) => p.name.toLowerCase(), type: 'text' },
  { key: 'fuel', label: 'Fuel', value: (p) => FUEL_BY_KEY.get(p.group).label, type: 'text' },
  { key: 'mw', label: 'MW', value: (p) => p.mw, type: 'num' },
  { key: 'age', label: 'Age', value: (p) => plantAge(p), type: 'num', title: 'Age in 2017 (years)' },
  { key: 'cf', label: 'CF', value: (p) => capacityFactor(p)?.value ?? null, type: 'num', title: 'Capacity factor 2017' },
  { key: 'sitePv', label: 'Site PV', value: (p) => p.sitePv ?? null, type: 'num', title: 'Solar yield at the plant site, kWh/kWp/yr (Global Solar Atlas)' },
  { key: 'siteCf', label: 'Site wind', value: (p) => p.siteCf ?? null, type: 'num', title: 'Wind capacity factor at the plant site, IEC class 2, 100 m (Global Wind Atlas)' },
];

export default function PlantTable({ plants, iso3, basketIds, hoveredId, actions, onTip }) {
  const [sort, setSort] = useState({ key: 'mw', dir: -1 });
  const sorted = useMemo(() => {
    const col = COLUMNS.find((c) => c.key === sort.key);
    // Missing values (unknown age, no generation) always sort LAST, in either direction:
    // they are unknown, not small.
    return [...plants].sort((a, b) => {
      const va = col.value(a);
      const vb = col.value(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [plants, sort]);
  const rows = sorted.slice(0, MAX_ROWS);

  const header = (c) => {
    const active = sort.key === c.key;
    return (
      <th key={c.key} scope="col" aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={c.type === 'num' ? 'is-num' : ''}>
        <button type="button" title={c.title} onClick={() => setSort({ key: c.key, dir: active ? -sort.dir : c.type === 'num' ? -1 : 1 })}>
          {c.label}
          <span aria-hidden="true" className="sort-icon">{active ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
        </button>
      </th>
    );
  };

  return (
    <div className="plant-table-wrap" tabIndex={-1}>
      <table className="plant-table">
        <caption className="sr-only">Plants, sortable; {rows.length < plants.length ? `first ${rows.length} of ${plants.length}` : `${plants.length} plants`}</caption>
        <thead>
          <tr>
            {COLUMNS.map(header)}
            <th scope="col" className="is-num" title="Retired in the phase-out plan">Retire</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const cf = capacityFactor(p);
            const age = plantAge(p);
            const g = FUEL_BY_KEY.get(p.group);
            return (
              <tr
                key={p.id}
                className={p.id === hoveredId ? 'is-hovered' : ''}
                onPointerEnter={(e) => {
                  actions.setHoveredPlant(p.id);
                  onTip(null);
                  void e;
                }}
                onPointerLeave={() => actions.setHoveredPlant(null)}
              >
                <td className="name" title={p.name}>{p.name}</td>
                <td className="fuel" title={g.label}><span className="swatch" style={{ background: g.color }} aria-hidden="true" /><span className="fuel-label">{g.label}</span></td>
                <td className="is-num">{formatInt(p.mw)}</td>
                <td className={age == null ? 'is-num muted' : 'is-num'}>{age == null ? '–' : age < 0 ? 'new' : age}</td>
                <td className={cf ? 'is-num' : 'is-num muted'}>
                  {cf ? formatPct(cf.value) : '–'}
                  {cf?.source === 'estimated' && <abbr title="Estimated by WRI (no reported generation)" className="est">E</abbr>}
                  {cf?.outOfRange && <span title="Outside 0–100%: data error" className="warn"> ⚠</span>}
                </td>
                <td className={p.sitePv == null ? 'is-num muted' : 'is-num'}>{p.sitePv == null ? '–' : formatInt(p.sitePv)}</td>
                <td className={p.siteCf == null ? 'is-num muted' : 'is-num'}>{p.siteCf == null ? '–' : formatPct(p.siteCf)}</td>
                <td className="is-num">
                  <input
                    type="checkbox"
                    checked={basketIds.has(p.id)}
                    onChange={() => actions.toggleBasket(p.id, iso3)}
                    aria-label={`${p.name} in phase-out basket`}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {plants.length > MAX_ROWS && <p className="legend-note">First {MAX_ROWS} of {formatInt(plants.length)} shown</p>}
      <p className="legend-note">E = estimated by WRI · ⚠ = outside 0–100%</p>
    </div>
  );
}
