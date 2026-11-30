/**
 * Potential vs. use (T1, T5): the first view after selecting a country.
 * "How much of its renewable potential is the country using, and where is it?"
 *
 * One aligned bullet-chart row per resource (solar, onshore wind, offshore wind):
 *   background band  = estimated potential (TWh/yr) under the current assumptions
 *   inner bar        = current generation (OWID, chosen year), in the fuel colour
 *   vertical tick    = national electricity demand (same year), across all rows
 * LINEAR axis with an axis BREAK: bars keep lengths proportional to TWh, which
 * is what bars encode (Cleveland & McGill: length from a common zero). The
 * axis is sized to demand; a potential far above demand is drawn up to the
 * edge with a break mark and its value printed. A log axis was rejected: bar
 * lengths on a log axis are meaningless, and a ministry audience reads them as
 * linear. The ratio is stated in words instead ("could cover 6× demand").
 *
 * Sliders set the assumptions (shared state). Moving a solar or wind slider
 * switches the map to that resource and tints the cells "in use" (best land
 * first), which links the calculator to the map.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useData, useOwid, useRenewables } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { computePotential, DEFAULTS, RANGES, SOURCES } from '../../data/potential.js';
import { formatInt } from '../../lib/format.js';
import './Potential.css';

const fmtTwh = (v) => (v == null ? '–' : v >= 100 ? `${formatInt(v)} TWh` : v >= 1 ? `${v.toFixed(1)} TWh` : `${v.toFixed(2)} TWh`);
const fmtShare = (v) => (v == null ? '–' : v < 0.001 ? '<0.1%' : v < 0.1 ? `${(v * 100).toFixed(1)}%` : `${Math.round(v * 100)}%`);
const fmtTimes = (v) => (v >= 10 ? `${formatInt(v)}×` : `${v.toFixed(1)}×`);

export default function PotentialView() {
  const { state } = useSelection();
  if (!state.main) return null;
  return <Potential key={state.main} iso3={state.main} />;
}

function Potential({ iso3 }) {
  const { countryById, meta } = useData();
  const { state, actions } = useSelection();
  const country = countryById.get(iso3);
  const { data: renewables, status } = useRenewables(iso3);
  const { data: owid } = useOwid(iso3);
  const [year, setYear] = useState(meta.referenceYear);
  const a = state.assumptions;
  const pot = useMemo(() => computePotential(renewables, country.offshore, a), [renewables, country.offshore, a]);

  const at = (k) => {
    if (!owid) return null;
    const i = owid.years.indexOf(year);
    return i < 0 ? null : owid[k]?.[i] ?? null;
  };
  const demand = at('demandTwh');
  const solarNow = at('solarTwh');
  const windNow = at('windTwh');
  const offTwh = pot.offshore && !pot.offshore.missing ? pot.offshore.twh : null;
  const windPot = pot.wind ? pot.wind.twh + (offTwh ?? 0) : null;

  if (status === 'loading') return <p className="panel-hint">Loading resource data…</p>;
  if (!renewables) return <p className="panel-hint">No solar or wind resource data for {country.name}.</p>;

  const rows = [
    { key: 'solar', label: 'Solar', fuel: 'solar', potential: pot.solar?.twh ?? null, current: solarNow, currentNote: null },
    { key: 'wind', label: 'Onshore wind', fuel: 'wind', potential: pot.wind?.twh ?? null, current: windNow, currentNote: 'all wind' },
    {
      key: 'offshore', label: 'Offshore wind', fuel: 'wind', potential: offTwh, current: null,
      empty: pot.offshore == null ? 'No offshore potential (no sea zone in the data)' : pot.offshore.missing ? 'Offshore potential: value missing in the source' : null,
    },
  ];

  function set(group, key, value) {
    actions.setAssumption(group, key, value);
    if (group === 'solar' || group === 'wind') actions.setResourceLayer(group);
  }

  return (
    <div className="tab-view potential-view">
      <header className="view-controls">
        <p className="panel-hint">Estimates under the assumptions below, not forecasts.</p>
        <div className="segmented" role="group" aria-label="Year of current generation and demand">
          {[meta.referenceYear, meta.owid.lastYear].map((y) => (
            <button key={y} type="button" aria-pressed={year === y} className={year === y ? 'is-on' : ''} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      </header>

      <div className="potential-lede" aria-live="polite">
        <Headline name={country.name} label="solar" current={solarNow} potential={pot.solar?.twh} demand={demand} year={year} />
        <Headline name={country.name} label={offTwh != null ? 'wind (onshore + offshore)' : 'onshore wind'} current={windNow} potential={windPot} demand={demand} year={year} />
      </div>

      <BulletChart rows={rows} demand={demand} year={year} />
      <p className="legend-note bullet-key">
        <span className="key-band" aria-hidden="true" /> estimated potential <span className="key-bar" aria-hidden="true" /> generation in {year} (OWID)
        <span className="key-tick" aria-hidden="true" /> demand · *OWID does not split wind, so all current wind is on the onshore row.
      </p>

      <section className="assumptions" aria-label="Assumptions">
        <h3 className="legend-title">
          Potential assumptions <span className="legend-channel">the ceiling, best land first · new build is set in the Phase-out plan</span>{' '}
          <button type="button" className="link-button" onClick={actions.resetAssumptions}>reset</button>
        </h3>
        <div className="assumption-grid">
          <fieldset>
            <legend>Solar</legend>
            <Slider id="pot-solar-share" label="Usable land" value={a.solar.share} range={RANGES.solarShare} fmt={(v) => `${(v * 100).toFixed(1)}%`}
              km2Total={renewables.solar.validKm2}
              onChange={(v) => set('solar', 'share', v)} note={pot.solar ? `${formatInt(pot.solar.gw)} GW could fit` : ''} />
            <Slider id="pot-solar-density" label="Capacity density" value={a.solar.density} range={RANGES.solarDensity} fmt={(v) => `${v} MW/km²`} source={SOURCES.solarDensity}
              onChange={(v) => set('solar', 'density', v)} isDefault={a.solar.density === DEFAULTS.solar.density} />
          </fieldset>
          <fieldset>
            <legend>Onshore wind</legend>
            <Slider id="pot-wind-share" label="Usable land" value={a.wind.share} range={RANGES.windShare} fmt={(v) => `${(v * 100).toFixed(1)}%`}
              km2Total={renewables.wind.validKm2}
              onChange={(v) => set('wind', 'share', v)} note={pot.wind ? `${formatInt(pot.wind.gw)} GW could fit` : ''} />
            <Slider id="pot-wind-density" label="Capacity density" value={a.wind.density} range={RANGES.windDensity} fmt={(v) => `${v.toFixed(1)} MW/km²`} source={SOURCES.windDensity}
              onChange={(v) => set('wind', 'density', v)} isDefault={a.wind.density === DEFAULTS.wind.density} />
          </fieldset>
          <fieldset>
            <legend>Offshore wind</legend>
            <Slider id="pot-off-cf" label="Capacity factor" value={a.offshore.cf} range={RANGES.offshoreCf} fmt={(v) => `${Math.round(v * 100)}%`} source={SOURCES.offshoreCf}
              onChange={(v) => actions.setAssumption('offshore', 'cf', v)} isDefault={a.offshore.cf === DEFAULTS.offshore.cf} disabled={!country.offshore} />
            <label className="check">
              <input type="checkbox" checked={a.offshore.floating} disabled={!country.offshore} onChange={(e) => actions.setAssumption('offshore', 'floating', e.target.checked)} />
              Include floating foundations
            </label>
            {country.offshore && (
              <p className="slider-note">
                EEZ {country.offshore.year}: fixed {country.offshore.fixedGw == null ? 'missing' : `${formatInt(country.offshore.fixedGw)} GW`}, floating{' '}
                {country.offshore.floatingGw == null ? 'missing' : `${formatInt(country.offshore.floatingGw)} GW`}
              </p>
            )}
          </fieldset>
        </div>
      </section>

      <Momentum owid={owid} lastYear={meta.owid.lastYear} />

      <details className="methods">
        <summary className="legend-title">Method, sources and simplifications</summary>
        <p>
          Potential = best land first: the usable share of land is filled from the highest-yield cells down (solar: PVOUT × 365 kWh/kWp/yr;
          wind: capacity factor × 8,760 h), times the capacity density. Offshore = World Bank technical potential in the country’s own EEZ (GW)
          × capacity factor × 8,760 h. Current generation and demand: Our World in Data, {year}.
        </p>
        <ul>
          <li>No land-use exclusions (protected areas, cities, water, slopes) beyond what “usable land” implies.</li>
          <li>Solar and wind may compete for the same land; this is not modelled (the two rows can overlap).</li>
          <li>One standard technology everywhere: fixed-tilt PV and an IEC class 2 turbine at 100 m.</li>
          <li>Annual energy only: no hourly or seasonal match with demand, no storage or grid limits.</li>
          {renewables.solar.validKm2 < renewables.solar.insideKm2 * 0.99 && (
            <li>Solar data cover only {fmtShare(renewables.solar.validKm2 / renewables.solar.insideKm2)} of {country.name}’s land (the atlas stops at 65°N); the rest is counted as unknown, not zero.</li>
          )}
        </ul>
        <p className="muted">
          Sources: {meta.renewables.solar.short}; {meta.renewables.wind.short}; World Bank Data360 offshore potential (2019). {SOURCES.solarDensity}{' '}
          {SOURCES.windDensity} {SOURCES.offshoreCf} Usable land share: {SOURCES.share}
        </p>
      </details>
    </div>
  );
}

function Headline({ name, label, current, potential, demand, year }) {
  if (potential == null || potential <= 0) return <p>No {label} potential could be estimated for {name}.</p>;
  if (current != null && current > potential) {
    // Never "uses 117% of its potential": the estimate is too low for these assumptions.
    return (
      <p>
        {name}’s {label} generation ({fmtTwh(current)}) <strong>already exceeds</strong> the potential estimated with these land
        assumptions ({fmtTwh(potential)}): raise the usable land below. No new {label} can be added in the plan until it does.
      </p>
    );
  }
  return (
    <p>
      {name} {year >= 2020 ? 'uses' : `used (${year})`} <strong>{current == null ? 'an unknown share' : fmtShare(current / potential)}</strong> of its
      estimated {label} potential{demand ? <>; that potential could cover <strong>{fmtTimes(potential / demand)}</strong> its electricity demand</> : ''}.
    </p>
  );
}

/**
 * One assumption: a slider plus, for land, an exact km² field (both edit the
 * same share). Sources open in place on click (a native <details>), so they work
 * with mouse, keyboard and touch, unlike a hover-only title tooltip.
 */
function Slider({ id, label, value, range, fmt, onChange, note, source, isDefault, disabled, km2Total }) {
  const [min, max, step] = range;
  const km2 = km2Total != null ? Math.round(value * km2Total) : null;
  return (
    <div className={disabled ? 'slider is-disabled' : 'slider'}>
      <label className="slider-head" htmlFor={id}>
        <span>{label}</span>
        <span className="slider-value">{fmt(value)}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={Math.min(max, value)} disabled={disabled} onChange={(e) => onChange(+e.target.value)} />
      {km2Total != null && (
        <span className="km2-field">
          <input
            type="number"
            min={0}
            max={Math.round(km2Total)}
            step={km2Total > 50000 ? 100 : 10}
            value={km2}
            disabled={disabled}
            aria-label={`${label} in square kilometres`}
            onChange={(e) => {
              const v = Math.max(0, Math.min(km2Total, +e.target.value || 0));
              onChange(v / km2Total);
            }}
          />
          <span>km² of {formatInt(km2Total)}</span>
        </span>
      )}
      {note && <span className="slider-note">{note}</span>}
      {source && (
        <details className="source-note">
          <summary>{isDefault ? 'Default' : 'Changed'} · source</summary>
          <p>{source}</p>
        </details>
      )}
    </div>
  );
}

const ROW = 30;
const LABEL_W = 96;
const VALUE_W = 104;

function BulletChart({ rows, demand, year }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-ink-subtle', 'color-surface', 'color-rule']), []);
  const height = rows.length * ROW + 34;

  useEffect(() => {
    if (!width) return;
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', height);
    svg.selectAll('*').remove();
    const vals = rows.flatMap((r) => [r.current ?? 0]);
    // Axis sized to demand (the reference that matters); potentials beyond it are broken.
    const xMax = Math.max(demand ? demand * 1.35 : 0, d3.max(vals) * 1.15 || 0, demand ? 0 : d3.max(rows, (r) => r.potential ?? 0) || 1);
    const x = d3.scaleLinear().domain([0, xMax]).nice().range([LABEL_W, width - VALUE_W]);
    const top = 22;
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${top + rows.length * ROW})`)
      .call(d3.axisBottom(x).ticks(4).tickFormat((d) => `${formatInt(d)}`).tickSize(-(rows.length * ROW)).tickSizeOuter(0));
    svg.append('text').attr('class', 'ax-title').attr('x', width - VALUE_W).attr('y', top + rows.length * ROW + 28).attr('text-anchor', 'end').text('TWh per year');
    const H = ROW - 8;
    rows.forEach((r, i) => {
      const y0 = top + i * ROW;
      const color = FUEL_BY_KEY.get(r.fuel).color;
      svg.append('text').attr('class', 'bullet-label').attr('x', 0).attr('y', y0 + ROW / 2).attr('dy', '0.35em').text(r.label);
      if (r.empty || r.potential == null) {
        svg.append('text').attr('class', 'bullet-empty').attr('x', LABEL_W + 4).attr('y', y0 + ROW / 2).attr('dy', '0.35em').text(r.empty ?? 'no estimate');
        return;
      }
      const broken = r.potential > xMax;
      const pEnd = x(Math.min(r.potential, xMax));
      svg.append('rect').attr('x', LABEL_W).attr('y', y0 + 4).attr('height', H).attr('width', Math.max(0, pEnd - LABEL_W))
        .attr('fill', color).attr('fill-opacity', 0.28).attr('stroke', d3.color(color).darker(0.6)).attr('stroke-opacity', 0.5).attr('stroke-width', 0.75);
      if (broken) {
        // Axis break: two white slashes near the end, value printed beside it.
        const bx = pEnd - 14;
        for (const dx of [0, 5]) {
          svg.append('line').attr('x1', bx + dx - 3).attr('x2', bx + dx + 3).attr('y1', y0 + 4 + H + 2).attr('y2', y0 + 2)
            .attr('stroke', tokens['color-surface']).attr('stroke-width', 2.5);
        }
      }
      if (r.current != null) {
        svg.append('rect').attr('x', LABEL_W).attr('y', y0 + 4 + H * 0.3).attr('height', H * 0.4).attr('width', Math.max(r.current > 0 ? 1.5 : 0, x(r.current) - LABEL_W))
          .attr('fill', color).attr('stroke', tokens['color-ink']).attr('stroke-width', 0.75);
      }
      svg.append('text').attr('class', 'bullet-value').attr('x', width - VALUE_W + 6).attr('y', y0 + ROW / 2 - 5).attr('dy', '0.35em')
        .text(`${broken ? '⫽ ' : ''}${fmtTwh(r.potential)}`);
      svg.append('text').attr('class', 'bullet-sub').attr('x', width - VALUE_W + 6).attr('y', y0 + ROW / 2 + 7).attr('dy', '0.35em')
        .text(r.current == null ? '' : `now ${fmtTwh(r.current)}${r.currentNote ? '*' : ''}`);
    });
    if (demand) {
      svg.append('line').attr('x1', x(demand)).attr('x2', x(demand)).attr('y1', top - 4).attr('y2', top + rows.length * ROW)
        .attr('stroke', tokens['color-ink']).attr('stroke-width', 2);
      svg.append('text').attr('class', 'bullet-demand').attr('x', x(demand)).attr('y', top - 8).attr('text-anchor', 'middle')
        .text(`Demand ${year}: ${fmtTwh(demand)}`);
    }
  }, [rows, demand, width, height, year, tokens]);

  const label = rows.map((r) => `${r.label}: potential ${fmtTwh(r.potential)}, generation ${fmtTwh(r.current)}`).join('; ');
  return (
    <div ref={ref} className="bullet-chart">
      <svg ref={svgRef} role="img" aria-label={`${label}. Demand ${fmtTwh(demand)}.`} />
    </div>
  );
}

const M_W = 200;
const M_H = 74;
function Momentum({ owid: full, lastYear }) {
  // Only complete years (the newest OWID year is partial; see meta.owid.lastYear).
  const owid = useMemo(() => {
    if (!full) return null;
    const n = full.years.filter((y) => y <= lastYear).length;
    return { years: full.years.slice(0, n), solarShare: full.solarShare.slice(0, n), windShare: full.windShare.slice(0, n) };
  }, [full, lastYear]);
  const svgRefs = { solar: useRef(null), wind: useRef(null) };
  const ink = useMemo(() => readTokens(['color-ink'])['color-ink'], []);
  const yMax = owid ? Math.max(5, d3.max([...owid.solarShare, ...owid.windShare].filter((v) => v != null)) * 1.1) : 5;
  useEffect(() => {
    if (!owid) return;
    for (const key of ['solar', 'wind']) {
      const svg = d3.select(svgRefs[key].current);
      svg.selectAll('*').remove();
      const x = d3.scaleLinear().domain(d3.extent(owid.years)).range([28, M_W - 6]);
      const y = d3.scaleLinear().domain([0, yMax]).nice().range([M_H - 16, 6]); // shared y: solar and wind comparable
      svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${M_H - 16})`).call(d3.axisBottom(x).tickValues([2000, 2010, 2020]).tickFormat(d3.format('d')).tickSizeOuter(0));
      svg.append('g').attr('class', 'axis').attr('transform', 'translate(28,0)').call(d3.axisLeft(y).ticks(3).tickFormat((d) => `${d}%`).tickSize(-(M_W - 34)));
      const pts = owid.years.map((yr, i) => [yr, owid[`${key}Share`][i]]);
      const color = FUEL_BY_KEY.get(key).color;
      svg.append('path').attr('d', d3.area().defined((d) => d[1] != null).x((d) => x(d[0])).y0(y(0)).y1((d) => y(d[1]))(pts)).attr('fill', color).attr('fill-opacity', 0.55);
      svg.append('path').attr('d', d3.line().defined((d) => d[1] != null).x((d) => x(d[0])).y((d) => y(d[1]))(pts)).attr('fill', 'none').attr('stroke', ink).attr('stroke-width', 1.25);
    }
  }, [owid, yMax, ink]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!owid) return null;
  const last = (k) => [...owid[k]].reverse().find((v) => v != null);
  return (
    <section className="momentum" aria-label="Momentum">
      <h3 className="legend-title">Momentum <span className="legend-channel">share of electricity, {owid.years[0]}–{owid.years.at(-1)}, same axis</span></h3>
      <div className="momentum-grid">
        {['solar', 'wind'].map((k) => (
          <figure key={k}>
            <figcaption>{k === 'solar' ? 'Solar' : 'Wind'} <span className="muted">{last(`${k}Share`)?.toFixed(1)}% latest</span></figcaption>
            <svg ref={svgRefs[k]} viewBox={`0 0 ${M_W} ${M_H}`} width="100%" role="img" aria-label={`${k} share of electricity, latest ${last(`${k}Share`)?.toFixed(1)}%`} />
          </figure>
        ))}
      </div>
    </section>
  );
}
