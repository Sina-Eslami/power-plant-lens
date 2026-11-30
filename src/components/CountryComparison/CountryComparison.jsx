/**
 * Country comparison view (T4 compare countries, T1 lock-in context).
 *
 * Rows = the country being advised + the comparison set (small multiples,
 * one row per country, main country first and highlighted). Per row:
 *   1. electricity mix as a 100% stacked horizontal bar, 8 fuel categories in
 *      the shared fuel colours, FOSSIL SEGMENTS FIRST (left-aligned): only the
 *      first segment of a stacked bar has a common baseline, so putting coal,
 *      oil and gas there makes the total fossil share directly comparable by
 *      position along a common scale (the most accurate channel, Cleveland &
 *      McGill) — the quantity the advisor cares about most.
 *   2. carbon intensity of electricity as a separate bar column on its own
 *      common scale (different unit, so it is juxtaposed, not stacked).
 * Below: small-multiple line charts of fossil share from 2000, all on the SAME
 * y-axis (0–100%), so slopes and levels compare across panels.
 *
 * Linking: hovering a row or a line panel sets selection.hovered (the globe
 * outlines that country); hovering a country on the globe highlights its row.
 * All drawing is D3 (joins into SVG); React only lays out and owns state.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useData, useOwidMany } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { FUEL_GROUPS } from '../../data/fuel.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import './CountryComparison.css';

/** The 8 OWID mix categories, in the shared fuel order and colours. */
const MIX = FUEL_GROUPS.filter((g) => g.kind !== 'unclassified').map((g) => ({ ...g, field: `${g.key}Share` }));
const ROW_H = 30;
const BAR_H = 18;
const NAME_W = 150;
const CI_W = 120;
const GAP = 20;

function rowData(iso3, series, year, country) {
  const base = { iso3, name: country?.name ?? iso3, missing: true, segments: [], fossil: null, ci: null };
  if (!series) return { ...base, reason: 'no OWID data for this country' };
  const i = series.years.indexOf(year);
  const shares = MIX.map((m) => series[m.field]?.[i]);
  if (i < 0 || shares.every((v) => v == null)) return { ...base, reason: `no electricity mix for ${year}` };
  let x0 = 0;
  const segments = MIX.map((m, k) => {
    const v = shares[k] ?? 0;
    const s = { key: m.key, label: m.label, color: m.color, kind: m.kind, value: v, x0 };
    x0 += v;
    return s;
  });
  // OWID shares sum to 100 for every country we checked; any remainder is
  // shown as a neutral "not attributed" segment rather than rescaled away.
  if (x0 < 99.5) segments.push({ key: 'rest', label: 'Not attributed', color: 'none', kind: 'rest', value: 100 - x0, x0 });
  return {
    ...base,
    missing: false,
    segments,
    fossil: series.fossilShare?.[i] ?? d3.sum(segments.filter((s) => s.kind === 'fossil'), (s) => s.value),
    ci: series.carbonIntensity?.[i] ?? null,
  };
}

const textOn = (hex) => {
  const c = d3.color(hex);
  if (!c) return 'currentColor';
  const { r, g, b } = c.rgb();
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum < 0.5 ? '#ffffff' : '#1c1e22';
};

export default function CountryComparison({ compact = false }) {
  const { countryById, meta } = useData();
  const { state, actions } = useSelection();
  const isoList = useMemo(() => (state.main ? [state.main, ...state.comparison] : []), [state.main, state.comparison]);
  const owid = useOwidMany(isoList);
  const [year, setYear] = useState(meta.referenceYear);
  const [tip, setTip] = useState(null);

  if (!state.main) return null;

  const rows = isoList.map((iso3) => rowData(iso3, owid.get(iso3), year, countryById.get(iso3)));
  const loading = isoList.some((iso3) => !owid.has(iso3));
  const years = [meta.referenceYear, meta.owid.lastYear];

  return (
    <div className={compact ? 'tab-view comparison-view is-compact' : 'tab-view comparison-view'}>
      <header className={compact ? 'sr-only' : 'view-controls'}>
        <p className={compact ? 'sr-only' : 'panel-hint'}>
          {state.comparison.length
            ? 'Advised country (marked) and comparison set.'
            : 'Add comparison countries: shift-click the globe or “+ compare” in search.'}
        </p>
        {!compact && <div className="segmented" role="group" aria-label="Year of electricity mix">
          {years.map((y) => (
            <button key={y} type="button" aria-pressed={year === y} className={year === y ? 'is-on' : ''} onClick={() => setYear(y)}>
              {y}
              {y === meta.referenceYear ? ' (reference)' : ' (latest)'}
            </button>
          ))}
        </div>}
      </header>

      <MixChart rows={rows} year={year} hovered={state.hovered} main={state.main} onHover={actions.setHovered} onTip={setTip} />
      <ul className="mix-legend" aria-label="Electricity mix categories">
        {MIX.map((m) => (
          <li key={m.key}>
            <span className="swatch" style={{ background: m.color }} aria-hidden="true" />
            {m.label}
          </li>
        ))}
      </ul>
      {loading && <p className="panel-hint">Loading…</p>}

      {!compact && <>
      <h3 className="comparison-subtitle">Fossil share of electricity, {meta.owid.firstYear}–{meta.owid.lastYear}</h3>
      <div className="multiples">
        {isoList.map((iso3) => (
          <TrendPanel
            key={iso3}
            name={countryById.get(iso3)?.name ?? iso3}
            series={owid.get(iso3)}
            isMain={iso3 === state.main}
            isHovered={iso3 === state.hovered}
            year={year}
            onEnter={() => actions.setHovered(iso3)}
            onLeave={() => actions.setHovered(null)}
          />
        ))}
      </div>
      <p className="legend-note">
        Source: Our World in Data (Ember, Energy Institute). Same y-axis (0–100%) in every panel. Vertical line: the year shown
        in the bars above.
      </p>
      </>}

      {/* Screen-reader equivalent of the bar chart. */}
      <table className="sr-only">
        <caption>Electricity mix in {year}, percent of generation, and carbon intensity</caption>
        <thead>
          <tr>
            <th scope="col">Country</th>
            {MIX.map((m) => <th key={m.key} scope="col">{m.label}</th>)}
            <th scope="col">Carbon intensity (gCO₂e/kWh)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.iso3}>
              <th scope="row">{r.name}</th>
              {r.missing ? <td colSpan={MIX.length + 1}>{r.reason}</td> : (
                <>
                  {MIX.map((m) => <td key={m.key}>{Math.round(r.segments.find((s) => s.key === m.key).value)}%</td>)}
                  <td>{r.ci == null ? 'no data' : Math.round(r.ci)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {tip && (
        <Tooltip x={tip.x} y={tip.y}>
          <div className="tooltip-title">{tip.row.name}, {year}</div>
          {tip.segment ? (
            <TooltipRow label={tip.segment.label}>{tip.segment.value.toFixed(1)}% of electricity</TooltipRow>
          ) : (
            <TooltipRow label="Carbon intensity">{tip.row.ci == null ? 'no data' : `${Math.round(tip.row.ci)} gCO₂e/kWh`}</TooltipRow>
          )}
          <TooltipRow label="Fossil total">{tip.row.fossil == null ? 'no data' : `${tip.row.fossil.toFixed(1)}%`}</TooltipRow>
        </Tooltip>
      )}
    </div>
  );
}

function MixChart({ rows, year, hovered, main, onHover, onTip }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(wrapRef);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-ink-subtle', 'color-rule', 'color-accent', 'color-accent-soft', 'color-bg']), []);
  const TOP = 40; // room for axis titles above the tick labels
  const height = rows.length * ROW_H + TOP + 6;

  useEffect(() => {
    if (!width) return;
    const mixW = Math.max(120, width - NAME_W - GAP - CI_W);
    const x = d3.scaleLinear().domain([0, 100]).range([NAME_W, NAME_W + mixW]);
    const ciMax = Math.max(800, d3.max(rows, (r) => r.ci) ?? 0);
    const ciX0 = NAME_W + mixW + GAP;
    const xc = d3.scaleLinear().domain([0, ciMax]).nice().range([ciX0, width - 44]);
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', height);

    // Axes (top): shared 0–100% scale and the carbon-intensity scale.
    const axes = svg.selectAll('g.axes').data([0]).join('g').attr('class', 'axes').attr('transform', `translate(0,${TOP - 2})`);
    axes.selectAll('g.ax-mix').data([0]).join('g').attr('class', 'ax-mix axis')
      .call(d3.axisTop(x).tickValues([0, 25, 50, 75, 100]).tickFormat((d) => `${d}%`).tickSize(-(rows.length * ROW_H)));
    axes.selectAll('g.ax-ci').data([0]).join('g').attr('class', 'ax-ci axis')
      .call(d3.axisTop(xc).ticks(Math.max(2, Math.floor(CI_W / 60))).tickSize(-(rows.length * ROW_H)));
    axes.selectAll('text.ax-title').data([0]).join('text').attr('class', 'ax-title')
      .attr('x', ciX0).attr('y', -22).attr('text-anchor', 'start').text('gCO₂e/kWh');
    axes.selectAll('text.ax-title-mix').data([0]).join('text').attr('class', 'ax-title')
      .attr('x', NAME_W).attr('y', -22).attr('text-anchor', 'start').text(`Electricity mix ${year}, fossil first`);
    axes.selectAll('text.ax-title-fossil').data([0]).join('text').attr('class', 'ax-title')
      .attr('x', NAME_W - 10).attr('y', -8).attr('text-anchor', 'end').text('fossil');

    const row = svg.selectAll('g.row').data(rows, (d) => d.iso3).join((enter) => {
      const g = enter.append('g').attr('class', 'row');
      g.append('rect').attr('class', 'row-band');
      g.append('text').attr('class', 'row-name');
      g.append('text').attr('class', 'row-fossil');
      g.append('g').attr('class', 'segs');
      g.append('rect').attr('class', 'ci-bar');
      g.append('text').attr('class', 'ci-label');
      g.append('text').attr('class', 'row-missing');
      return g;
    });
    row.attr('transform', (d, i) => `translate(0,${TOP + i * ROW_H})`)
      .on('pointerenter', (e, d) => onHover(d.iso3))
      .on('pointerleave', () => {
        onHover(null);
        onTip(null);
      });
    row.select('.row-band').attr('x', 0).attr('y', 0).attr('width', width).attr('height', ROW_H)
      .attr('fill', (d) => (d.iso3 === hovered ? tokens['color-accent-soft'] : d.iso3 === main ? tokens['color-bg'] : 'transparent'));
    row.select('.row-name').attr('x', 8).attr('y', ROW_H / 2).attr('dy', '0.35em')
      .attr('font-weight', (d) => (d.iso3 === main ? 700 : 400))
      .text((d) => (d.name.length > 13 ? `${d.name.slice(0, 12)}…` : d.name));
    row.select('.row-fossil').attr('x', NAME_W - 10).attr('y', ROW_H / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
      .text((d) => (d.fossil == null ? '' : `${Math.round(d.fossil)}%`));
    row.select('.row-missing').attr('x', NAME_W + 4).attr('y', ROW_H / 2).attr('dy', '0.35em')
      .text((d) => (d.missing ? d.reason : ''));
    // Accent marker for the main country: a bar on the left edge (outline language of the globe).
    row.selectAll('rect.main-mark').data((d) => (d.iso3 === main ? [d] : [])).join('rect').attr('class', 'main-mark')
      .attr('x', 0).attr('y', 3).attr('width', 3).attr('height', ROW_H - 6).attr('fill', tokens['color-accent']);

    const y0 = (ROW_H - BAR_H) / 2;
    const seg = row.select('g.segs').selectAll('g.seg').data((d) => d.segments.map((s) => ({ ...s, row: d })), (s) => s.key)
      .join((enter) => {
        const g = enter.append('g').attr('class', 'seg');
        g.append('rect');
        g.append('text');
        return g;
      });
    seg.select('rect').attr('x', (s) => x(s.x0)).attr('y', y0).attr('height', BAR_H)
      .attr('width', (s) => Math.max(0, x(s.x0 + s.value) - x(s.x0)))
      .attr('fill', (s) => (s.color === 'none' ? 'url(#rest-hatch)' : s.color))
      .attr('stroke', '#ffffff').attr('stroke-width', 0.75);
    seg.select('text').attr('x', (s) => x(s.x0) + 4).attr('y', ROW_H / 2).attr('dy', '0.35em')
      .attr('fill', (s) => textOn(s.color))
      .text((s) => (x(s.x0 + s.value) - x(s.x0) > 30 ? `${Math.round(s.value)}%` : ''));
    seg.on('pointermove', (e, s) => onTip({ x: e.clientX, y: e.clientY, row: s.row, segment: s }));

    row.select('.ci-bar').attr('x', ciX0).attr('y', y0 + 3).attr('height', BAR_H - 6)
      .attr('width', (d) => (d.ci == null ? 0 : xc(d.ci) - ciX0))
      .attr('fill', tokens['color-ink-muted'])
      .on('pointermove', (e, d) => onTip({ x: e.clientX, y: e.clientY, row: d }));
    row.select('.ci-label').attr('x', (d) => (d.ci == null ? ciX0 : xc(d.ci) + 4)).attr('y', ROW_H / 2).attr('dy', '0.35em')
      .text((d) => (d.missing ? '' : d.ci == null ? 'no data' : Math.round(d.ci)));
  }, [rows, width, height, hovered, main, year, tokens, onHover, onTip]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={wrapRef} className="mix-chart">
      <svg ref={svgRef} aria-hidden="true">
        <defs>
          <pattern id="rest-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="#b9b4aa" strokeWidth="1.2" />
          </pattern>
        </defs>
      </svg>
    </div>
  );
}

const TREND_W = 220;
const TREND_H = 112;
const M = { top: 8, right: 10, bottom: 20, left: 30 };

function TrendPanel({ name, series, isMain, isHovered, year, onEnter, onLeave }) {
  const svgRef = useRef(null);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-accent', 'color-rule-strong']), []);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    if (!series) return;
    const x = d3.scaleLinear().domain(d3.extent(series.years)).range([M.left, TREND_W - M.right]);
    const y = d3.scaleLinear().domain([0, 100]).range([TREND_H - M.bottom, M.top]); // shared across panels
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${TREND_H - M.bottom})`)
      .call(d3.axisBottom(x).tickValues([2000, 2010, 2020]).tickFormat(d3.format('d')).tickSizeOuter(0));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${M.left},0)`)
      .call(d3.axisLeft(y).tickValues([0, 50, 100]).tickFormat((d) => `${d}%`).tickSize(-(TREND_W - M.left - M.right)));
    svg.append('line').attr('class', 'year-rule')
      .attr('x1', x(year)).attr('x2', x(year)).attr('y1', M.top).attr('y2', TREND_H - M.bottom);
    const pts = series.years.map((yr, i) => [yr, series.fossilShare[i]]);
    const line = d3.line().defined((d) => d[1] != null).x((d) => x(d[0])).y((d) => y(d[1]));
    svg.append('path').attr('d', line(pts)).attr('fill', 'none')
      .attr('stroke', isMain ? tokens['color-accent'] : tokens['color-ink'])
      .attr('stroke-width', isMain ? 2.25 : 1.5);
    const cur = pts.find((p) => p[0] === year);
    if (cur && cur[1] != null) {
      svg.append('circle').attr('cx', x(cur[0])).attr('cy', y(cur[1])).attr('r', 3)
        .attr('fill', isMain ? tokens['color-accent'] : tokens['color-ink']);
    }
  }, [series, isMain, year, tokens]);

  const first = series?.fossilShare.find((v) => v != null);
  const last = series ? [...series.fossilShare].reverse().find((v) => v != null) : null;
  return (
    <figure
      className={['trend', isMain ? 'is-main' : '', isHovered ? 'is-hovered' : ''].join(' ')}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <figcaption>
        <span className="trend-name">{name}</span>
        {series && first != null && (
          <span className="trend-delta">{Math.round(first)}% → {Math.round(last)}%</span>
        )}
      </figcaption>
      {series ? (
        <svg ref={svgRef} width={TREND_W} height={TREND_H} viewBox={`0 0 ${TREND_W} ${TREND_H}`} role="img"
          aria-label={`${name}: fossil share of electricity from ${first == null ? 'no data' : `${Math.round(first)}%`} in ${series.years[0]} to ${last == null ? 'no data' : `${Math.round(last)}%`} in the latest year.`} />
      ) : (
        <p className="trend-missing">No OWID data</p>
      )}
    </figure>
  );
}
