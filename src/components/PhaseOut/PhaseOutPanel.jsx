/**
 * Phase-out plan (M4): T2 live impact readout + T5 system balance.
 *
 *   1. Impact figures for the basket (in this country): MW retired and share of
 *      national fossil capacity; 2017 GWh affected, split Reported / Estimated;
 *      share of national fossil generation and of demand.
 *   2. Remaining capacity by fuel: what is left on the grid afterwards.
 *   3. System balance (OWID, 2017): generation by fuel vs. demand, net imports
 *      with a diverging cue (left of zero = net exporter), and the basket's 2017
 *      generation on the same TWh scale: how much must be replaced.
 *   4. Coverage indicator: how much of national generation our plants cover.
 *   5. The basket list with remove buttons (hidden in presentation mode).
 *
 * The advisor builds the basket; the tool never ranks or recommends plants
 * (task analysis: "never output a black-box automated ranking").
 * Every number is a sum of recorded or WRI-estimated values, labelled as such.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as d3 from 'd3';
import { useData, useOwid, usePlants, useRenewables } from '../../state/data.jsx';
import { computeNewBuild, computePotential, sharesAfterPlan } from '../../data/potential.js';
import { FUEL_GROUPS } from '../../data/fuel.js';
import { REFERENCE_YEAR } from '../../data/derive.js';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { generation2017, plantAge } from '../../data/derive.js';
import { coverage, summarizeBasket, systemBalance } from '../../data/basket.js';
import { formatInt, formatMw, formatPct, formatTwh, plural } from '../../lib/format.js';
import './PhaseOut.css';

const pct = (v) => (v == null ? '–' : v > 0 && v < 0.005 ? '<1%' : formatPct(v));

export default function PhaseOutPanel({ presenting = false }) {
  const { state } = useSelection();
  if (!state.main) return <p className="panel-hint">Select a country first.</p>;
  return <PhaseOut key={state.main} iso3={state.main} presenting={presenting} />;
}

function PhaseOut({ iso3, presenting }) {
  const { countryById } = useData();
  const { state, actions } = useSelection();
  const country = countryById.get(iso3);
  const { plants } = usePlants(iso3);
  const { data: owid } = useOwid(iso3);
  const { data: renewables } = useRenewables(iso3);
  const potential = useMemo(() => computePotential(renewables, country.offshore, state.assumptions), [renewables, country.offshore, state.assumptions]);
  const owidAt = (k, year = REFERENCE_YEAR) => {
    if (!owid) return null;
    const i = owid.years.indexOf(year);
    return i < 0 ? null : owid[k]?.[i] ?? null;
  };
  // The plan's NEW renewables (default none), capped at the remaining potential.
  const current = { solar: owidAt('solarTwh'), wind: owidAt('windTwh') };
  const newBuild = useMemo(
    () => computeNewBuild(renewables, country.offshore, state.assumptions, state.newBuild, potential, current),
    [renewables, country.offshore, state.assumptions, state.newBuild, potential, current.solar, current.wind], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const ids = useMemo(() => new Set(state.basket.filter((b) => b.iso3 === iso3).map((b) => b.id)), [state.basket, iso3]);
  const basket = useMemo(() => plants.filter((p) => ids.has(p.id)), [plants, ids]);
  const summary = useMemo(() => summarizeBasket(basket, country, owid), [basket, country, owid]);
  const cov = useMemo(() => coverage(country, owid), [country, owid]);
  const basketByKind = useMemo(() => {
    const out = { fossil: 0, renewable: 0, other: 0 };
    for (const p of basket) {
      const g = generation2017(p).gwh ?? 0;
      const kind = FUEL_BY_KEY.get(p.group).kind;
      out[kind === 'fossil' ? 'fossil' : kind === 'renewable' ? 'renewable' : 'other'] += g / 1000;
    }
    return out;
  }, [basket]);
  const shares = owid ? sharesAfterPlan(owidAt, basketByKind, newBuild.total) : null;
  const fossilByGroup = useMemo(
    () => FUEL_GROUPS.filter((g) => g.kind === 'fossil').map((g) => ({ ...g, ids: plants.filter((p) => p.group === g.key).map((p) => p.id) })).filter((g) => g.ids.length),
    [plants],
  );
  const balance = useMemo(() => systemBalance(owid), [owid]);
  const elsewhere = state.basket.length - ids.size;

  return (
    <div className={presenting ? 'phaseout is-presenting' : 'phaseout'}>
      {!presenting && (
        <p className="phaseout-intro">
          {summary.count
            ? <>Impact of the <strong>{plural(summary.count, 'plant')}</strong> in the phase-out basket for {country.name}.</>
            : <>The basket for {country.name} is empty. Click plants on the map or in the plant comparison to add them.</>}
          {elsewhere > 0 && <span className="muted"> ({plural(elsewhere, 'plant')} in other countries’ baskets.)</span>}
        </p>
      )}

      {!presenting && fossilByGroup.length > 0 && (
        <div className="quick-add" role="group" aria-label="Add all plants of one fuel to the basket">
          <span>Add all:</span>
          {fossilByGroup.map((g) => {
            const all = g.ids.every((id) => ids.has(id));
            return (
              <button key={g.key} type="button" className={all ? 'chip-button is-on' : 'chip-button'} aria-pressed={all}
                onClick={() => (all ? g.ids.forEach((id) => actions.removeFromBasket(id)) : actions.addManyToBasket(g.ids, iso3))}>
                <span className="swatch" style={{ background: g.color }} aria-hidden="true" />
                {g.label} ({g.ids.length})
              </button>
            );
          })}
          {fossilByGroup.length > 1 && (
            <button type="button" className="chip-button"
              onClick={() => actions.addManyToBasket(fossilByGroup.flatMap((g) => g.ids), iso3)}>
              All fossil
            </button>
          )}
        </div>
      )}

      <dl className="kpis" aria-label="Phase-out impact">
        <div>
          <dt>Capacity retired</dt>
          <dd>{formatMw(summary.mw)}</dd>
          <dd className="kpi-sub">{pct(summary.shareOfFossilCapacity)} of fossil capacity</dd>
        </div>
        <div>
          <dt>{summary.year} generation affected</dt>
          <dd>{formatTwh(summary.gen.reported + summary.gen.estimated)}</dd>
          <dd className="kpi-sub">
            <span className="badge is-reported">Reported</span> {formatTwh(summary.gen.reported)}{' '}
            <span className="badge is-estimated">Estimated</span> {formatTwh(summary.gen.estimated)}
          </dd>
        </div>
        <div>
          <dt>Share of fossil generation</dt>
          <dd>{pct(summary.shareOfFossilGeneration)}</dd>
          <dd className="kpi-sub">of national coal + oil + gas TWh, {summary.year}</dd>
        </div>
        <div>
          <dt>Share of demand</dt>
          <dd>{pct(summary.shareOfDemand)}</dd>
          <dd className="kpi-sub">to be replaced by other supply</dd>
        </div>
      </dl>
      {(summary.gen.missing > 0 || summary.flagged > 0 || summary.nonFossilCount > 0) && (
        <p className="legend-note">
          {summary.gen.missing > 0 && `${plural(summary.gen.missing, 'plant')} without 2017 generation data (not in the GWh total). `}
          {summary.flagged > 0 && `⚠ ${plural(summary.flagged, 'plant')} with an impossible capacity factor (counted as recorded). `}
          {summary.nonFossilCount > 0 && `${plural(summary.nonFossilCount, 'non-fossil plant')} in the basket (counted in MW, not in fossil shares).`}
        </p>
      )}

      {!presenting && (
        <NewBuildControls country={country} renewables={renewables} potential={potential} newBuild={newBuild} nb={state.newBuild} actions={actions} />
      )}

      {shares && (
        <section className="phaseout-section">
          <h3 className="legend-title">Electricity mix before → after the plan <span className="legend-channel">{REFERENCE_YEAR}, share of generation</span></h3>
          <ShareShift shares={shares} name={country.name} />
        </section>
      )}

      <section className="phaseout-section">
        <h3 className="legend-title">
          Energy balance check, not a firm replacement plan{' '}
          <span
            className="info"
            tabIndex={0}
            title="Annual energy only. Solar and wind vary by hour and season, while fossil plants can run on demand, so replacing them also needs storage, grid capacity and backup. Equal TWh per year is a necessary check, not proof that the replacement works."
            aria-label="Why this is not a replacement plan: annual energy only; solar and wind vary by hour and season, so storage, grid and backup matter."
          >
            ⓘ
          </span>
        </h3>
        <BalanceCheck
          basket={summary.gen}
          newBuild={newBuild}
          demand={balance?.demand ?? null}
          year={summary.year}
        />
      </section>

      <section className="phaseout-section">
        <h3 className="legend-title">Remaining capacity by fuel <span className="legend-channel">bar = remaining · outline = retired</span></h3>
        <RemainingBars rows={summary.remaining} />
      </section>

      <section className="phaseout-section">
        <h3 className="legend-title">System balance, {summary.year} <span className="legend-channel">TWh · Our World in Data</span></h3>
        {balance ? <BalanceChart balance={balance} basketTwh={(summary.gen.reported + summary.gen.estimated) / 1000} note={!presenting} /> : <p className="legend-note">No OWID electricity data for {country.name}.</p>}
      </section>

      {/* In presentation the coverage figure is in the country header ("Coverage 2017"). */}
      {!presenting && <section className="phaseout-section coverage-indicator" aria-live="polite">
        <h3 className="legend-title">Database coverage</h3>
        {cov ? (
          <p>
            Plants in this database account for <strong>{pct(cov.ratio)}</strong> of {country.name}’s {summary.year} electricity generation (
            {formatTwh(cov.reported * 1000 + cov.estimated * 1000)} of {formatTwh(cov.national * 1000)}). Reported values alone cover{' '}
            {pct(cov.reportedRatio)}; the rest is WRI’s estimate.
            {cov.ratio > 1.05 && ' Above 100%: WRI estimates and OWID totals do not fully agree, so read shares as approximate.'}
          </p>
        ) : (
          <p className="legend-note">Coverage cannot be computed (no plant generation or no OWID generation for {summary.year}).</p>
        )}
      </section>}

      {!presenting && basket.length > 0 && (
        <section className="phaseout-section basket-list-section">
          <h3 className="legend-title">
            Basket ({basket.length}){' '}
            <button type="button" className="link-button" onClick={() => actions.clearBasket(iso3)}>clear all</button>
          </h3>
          <ul className="basket-list">
            {basket.map((p) => {
              const g = generation2017(p);
              const age = plantAge(p);
              return (
                <li key={p.id} onPointerEnter={() => actions.setHoveredPlant(p.id)} onPointerLeave={() => actions.setHoveredPlant(null)}>
                  <span className="swatch" style={{ background: FUEL_BY_KEY.get(p.group).color }} aria-hidden="true" />
                  <span className="basket-name" title={p.name}>{p.name}</span>
                  <span className="basket-meta">
                    {formatMw(p.mw)} · {age == null ? 'age unknown' : age < 0 ? 'after 2017' : `${age} yr`} ·{' '}
                    {g.gwh == null ? 'no gen.' : `${formatInt(g.gwh)} GWh`}
                    {g.source === 'estimated' && <abbr className="est" title="Estimated by WRI">E</abbr>}
                  </span>
                  <button type="button" className="chip-remove" aria-label={`Remove ${p.name} from the basket`} onClick={() => actions.removeFromBasket(p.id)}>×</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function RemainingBars({ rows }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink-muted', 'color-accent']), []);
  const ROW = 17;
  useEffect(() => {
    if (!width) return;
    const LABEL = 104;
    const VALUE = 134;
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.total) || 1]).range([LABEL, width - VALUE]);
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', rows.length * ROW + 2);
    const g = svg.selectAll('g.r').data(rows, (r) => r.key).join((e) => {
      const gg = e.append('g').attr('class', 'r');
      gg.append('text').attr('class', 'r-label');
      gg.append('rect').attr('class', 'r-retired');
      gg.append('rect').attr('class', 'r-remaining');
      gg.append('text').attr('class', 'r-value');
      return gg;
    });
    g.attr('transform', (d, i) => `translate(0,${i * ROW + 1})`);
    g.select('.r-label').attr('x', 0).attr('y', ROW / 2).attr('dy', '0.35em').text((d) => d.label);
    // Retired part: outline only in the accent (selection) colour, after the remaining part.
    g.select('.r-retired').attr('x', (d) => x(d.remaining)).attr('y', 3).attr('height', ROW - 6)
      .attr('width', (d) => Math.max(0, x(d.total) - x(d.remaining))).attr('fill', 'none')
      .attr('stroke', tokens['color-accent']).attr('stroke-width', (d) => (d.retired > 0 ? 1.5 : 0)).attr('stroke-dasharray', '3 2');
    g.select('.r-remaining').attr('x', LABEL).attr('y', 3).attr('height', ROW - 6)
      .attr('width', (d) => Math.max(0, x(d.remaining) - LABEL)).attr('fill', (d) => d.color);
    g.select('.r-value').attr('x', width - VALUE + 6).attr('y', ROW / 2).attr('dy', '0.35em')
      .text((d) => (d.retired > 0 ? `${formatInt(d.total)} → ${formatInt(d.remaining)} MW` : `${formatInt(d.total)} MW`));
  }, [rows, width, tokens]);
  return (
    <div ref={ref} className="remaining-bars">
      <svg ref={svgRef} role="img" aria-label={rows.map((r) => `${r.label}: ${formatInt(r.remaining)} of ${formatInt(r.total)} MW remain`).join('; ')} />
    </div>
  );
}

function BalanceChart({ balance, basketTwh, note = true }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-ink-subtle', 'color-rule', 'color-rule-strong', 'color-accent', 'color-surface']), []);
  const ROW = 24;
  const LABEL = 104;
  const rows = ['Generation', 'Demand', 'Net imports', 'Basket plants'];

  useEffect(() => {
    if (!width) return;
    const gen = balance.generation ?? d3.sum(balance.bySource, (s) => s.twh);
    const net = balance.netImports ?? 0;
    const hi = Math.max(gen, balance.demand ?? 0, net, basketTwh);
    const lo = Math.min(0, net);
    const x = d3.scaleLinear().domain([lo, hi]).nice().range([LABEL, width - 64]);
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', rows.length * ROW + 22);
    svg.selectAll('*').remove();
    const top = 4;
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${top + rows.length * ROW})`)
      .call(d3.axisBottom(x).ticks(4).tickSize(-(rows.length * ROW)).tickSizeOuter(0));
    // Zero line: the reference for the diverging net-imports bar.
    svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', top).attr('y2', top + rows.length * ROW)
      .attr('stroke', tokens['color-ink-muted']).attr('stroke-width', 1);
    const label = (i, t) => svg.append('text').attr('class', 'bal-label').attr('x', 0).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(t);
    const value = (i, v, at) => svg.append('text').attr('class', 'bal-value').attr('x', at + 4).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(v);
    const H = ROW - 8;
    rows.forEach((t, i) => label(i, t));

    // 1. Generation stacked by fuel (shared colours, fossil first).
    let acc = 0;
    for (const s of balance.bySource) {
      if (!s.twh) continue;
      svg.append('rect').attr('x', x(acc)).attr('y', top + 4).attr('height', H).attr('width', Math.max(0, x(acc + s.twh) - x(acc)))
        .attr('fill', s.color).attr('stroke', tokens['color-surface']).attr('stroke-width', 0.5)
        .append('title').text(`${s.label}: ${s.twh.toFixed(1)} TWh`);
      acc += s.twh;
    }
    value(0, `${gen.toFixed(0)} TWh`, x(acc));
    // 2. Demand.
    if (balance.demand != null) {
      svg.append('rect').attr('x', x(0)).attr('y', top + ROW + 4).attr('height', H).attr('width', x(balance.demand) - x(0)).attr('fill', tokens['color-ink-muted']);
      value(1, `${balance.demand.toFixed(0)} TWh`, x(balance.demand));
    }
    // 3. Net imports: DIVERGING from zero. Right = net importer, left = net exporter.
    if (balance.netImports != null) {
      const x0 = Math.min(x(0), x(net));
      const w = Math.abs(x(net) - x(0));
      svg.append('rect').attr('x', x0).attr('y', top + 2 * ROW + 4).attr('height', H).attr('width', Math.max(1, w))
        .attr('fill', net >= 0 ? tokens['color-ink'] : 'url(#export-hatch)').attr('stroke', tokens['color-ink']).attr('stroke-width', net >= 0 ? 0 : 1);
      const txt = net >= 0 ? `+${net.toFixed(1)} TWh (importer)` : `${net.toFixed(1)} TWh (exporter)`;
      svg.append('text').attr('class', 'bal-value').attr('x', net >= 0 ? x(net) + 4 : x(0) + 4).attr('y', top + 2 * ROW + ROW / 2).attr('dy', '0.35em').text(txt);
    } else {
      svg.append('text').attr('class', 'bal-value').attr('x', x(0) + 4).attr('y', top + 2 * ROW + ROW / 2).attr('dy', '0.35em').text('no data');
    }
    // 4. The basket's 2017 generation: the supply that must be replaced.
    svg.append('rect').attr('x', x(0)).attr('y', top + 3 * ROW + 4).attr('height', H).attr('width', Math.max(basketTwh > 0 ? 1 : 0, x(basketTwh) - x(0)))
      .attr('fill', 'none').attr('stroke', tokens['color-accent']).attr('stroke-width', 2);
    value(3, `${basketTwh.toFixed(1)} TWh`, x(basketTwh));
  }, [balance, basketTwh, width, tokens]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={ref} className="balance-chart">
      <svg ref={svgRef} role="img"
        aria-label={`In ${balance.year}: generation ${balance.generation?.toFixed(0) ?? 'unknown'} TWh, demand ${balance.demand?.toFixed(0) ?? 'unknown'} TWh, net imports ${balance.netImports?.toFixed(1) ?? 'unknown'} TWh, basket plants generated ${basketTwh.toFixed(1)} TWh.`}>
        <defs>
          <pattern id="export-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#545862" strokeWidth="1.5" />
          </pattern>
        </defs>
      </svg>
      {note && <p className="legend-note">Net imports: bar to the right of 0 = net importer, hatched bar to the left = net exporter.</p>}
    </div>
  );
}

/**
 * Energy balance check (T2): the basket's 2017 generation (reported vs.
 * estimated) against the new solar + wind generation the CURRENT potential
 * sliders imply, on one linear TWh axis, with demand as reference. Axis sized
 * to the larger of demand and the basket; a larger renewable figure is broken.
 */
function BalanceCheck({ basket, newBuild, demand, year }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-surface']), []);
  // Only what the plan BUILDS (Phase-out tab controls), never the theoretical potential.
  const solar = newBuild.solar.twh;
  const wind = newBuild.wind.twh;
  const off = newBuild.offshore.twh;
  const renew = solar + wind + off;
  const basketTwh = (basket.reported + basket.estimated) / 1000;
  const ROW = 26;
  const LABEL = 112;
  const VALUE = 74;

  useEffect(() => {
    if (!width) return;
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', 2 * ROW + 48);
    svg.selectAll('*').remove();
    const xMax = Math.max(demand ? demand * 1.15 : 0, basketTwh * 1.3, 1);
    const x = d3.scaleLinear().domain([0, xMax]).nice().range([LABEL, width - VALUE]);
    const top = 16;
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${top + 2 * ROW})`)
      .call(d3.axisBottom(x).ticks(4).tickSize(-(2 * ROW)).tickSizeOuter(0));
    svg.append('text').attr('class', 'ax-title').attr('x', width - VALUE).attr('y', top + 2 * ROW + 30).attr('text-anchor', 'end').text(`TWh per year (${year} for the basket)`);
    const H = ROW - 8;
    const label = (i, t) => svg.append('text').attr('class', 'bal-label').attr('x', 0).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(t);
    const value = (i, t) => svg.append('text').attr('class', 'bal-value').attr('x', width - VALUE + 4).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(t);
    const seg = (i, from, to, fill, opts = {}) => {
      const x0 = x(Math.min(from, xMax));
      const x1 = x(Math.min(to, xMax));
      if (x1 <= x0) return;
      svg.append('rect').attr('x', x0).attr('y', top + i * ROW + 4).attr('height', H).attr('width', x1 - x0)
        .attr('fill', fill).attr('stroke', opts.stroke ?? tokens['color-surface']).attr('stroke-width', opts.sw ?? 0.75).attr('stroke-dasharray', opts.dash ?? null);
    };
    // (a) Basket: reported solid, estimated dashed outline + hatch (same convention as the badges).
    label(0, 'Basket plants');
    seg(0, 0, basket.reported / 1000, tokens['color-ink-muted']);
    seg(0, basket.reported / 1000, basketTwh, 'url(#est-hatch)', { stroke: tokens['color-ink-muted'], sw: 1, dash: '3 2' });
    value(0, `${basketTwh.toFixed(1)} TWh`);
    // (b) New renewables at the current slider settings, in the fuel colours.
    label(1, 'New solar + wind');
    const wc = FUEL_BY_KEY.get('wind').color;
    seg(1, 0, solar, FUEL_BY_KEY.get('solar').color);
    seg(1, solar, solar + wind, wc);
    seg(1, solar + wind, renew, wc, { stroke: tokens['color-ink-muted'], sw: 0.75, dash: '2 2' });
    if (renew > xMax) {
      const bx = x(xMax) - 12;
      for (const dx of [0, 5]) svg.append('line').attr('x1', bx + dx - 3).attr('x2', bx + dx + 3).attr('y1', top + ROW + 4 + H + 2).attr('y2', top + ROW + 2).attr('stroke', tokens['color-surface']).attr('stroke-width', 2.5);
    }
    value(1, `${renew > xMax ? '⫽ ' : ''}${formatInt(renew)} TWh`);
    if (demand) {
      svg.append('line').attr('x1', x(demand)).attr('x2', x(demand)).attr('y1', top - 2).attr('y2', top + 2 * ROW).attr('stroke', tokens['color-ink']).attr('stroke-width', 2);
      svg.append('text').attr('class', 'bal-value').attr('x', x(demand)).attr('y', top - 5).attr('text-anchor', 'middle').text(`demand ${Math.round(demand)} TWh`);
    }
  }, [width, basket, basketTwh, solar, wind, off, renew, demand, year, tokens]);

  return (
    <div ref={ref} className="balance-chart">
      <svg ref={svgRef} role="img" aria-label={`Basket plants generated ${basketTwh.toFixed(1)} TWh in ${year}; new solar and wind at the current assumptions would generate ${formatInt(renew)} TWh per year; demand ${demand == null ? 'unknown' : Math.round(demand)} TWh.`}>
        <defs>
          <pattern id="est-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#6a6e76" strokeWidth="1.2" />
          </pattern>
        </defs>
      </svg>
      <p className="legend-note">
        {renew === 0
          ? 'The plan adds no new solar or wind (set new build above), so nothing replaces the basket yet.'
          : basketTwh > 0
            ? renew >= basketTwh
              ? `The plan’s new solar + wind would produce ${fmtX(renew / basketTwh)} the basket’s ${year} generation in a year.`
              : `The plan’s new solar + wind would replace ${formatPct(renew / basketTwh)} of the basket’s ${year} generation.`
            : 'Add plants to the basket to compare.'}{' '}
        {renew > 0 && `New: solar ${formatInt(solar)} · onshore wind ${formatInt(wind)} · offshore ${formatInt(off)} TWh. `}
        Basket: solid = reported, hatched = estimated.
      </p>
    </div>
  );
}

const fmtX = (v) => (v >= 10 ? `${formatInt(v)}×` : `${v.toFixed(1)}×`);

/**
 * New renewables in the plan (default: none). Solar and onshore wind are set
 * as km² of new land (best land first, within the potential land of the
 * Potential tab); offshore as GW (within the EEZ potential). New generation is
 * capped at the remaining potential (potential − current generation).
 */
function NewBuildControls({ country, renewables, potential, newBuild, nb, actions }) {
  const rows = [
    { key: 'solar', label: 'solar', unit: 'km²', max: potential.solar?.areaKm2 ?? 0, res: newBuild.solar, rem: newBuild.remaining.solar, record: renewables?.solar },
    { key: 'wind', label: 'onshore wind', unit: 'km²', max: potential.wind?.areaKm2 ?? 0, res: newBuild.wind, rem: newBuild.remaining.wind, record: renewables?.wind },
    { key: 'offshore', label: 'offshore wind', unit: 'GW', max: newBuild.remaining.offshoreGw, res: newBuild.offshore, rem: null },
  ];
  return (
    <section className="phaseout-section new-build" aria-label="New renewables in the plan">
      <h3 className="legend-title">New renewables in the plan <span className="legend-channel">best land first, within the potential (Potential tab)</span></h3>
      {rows.map((r) => {
        const on = nb[r.key] > 0;
        const unavailable = r.max <= 0 || (r.rem != null && r.rem <= 0);
        const step = r.unit === 'GW' ? 0.1 : Math.max(1, Math.round(r.max / 200));
        return (
          <div key={r.key} className={on ? 'nb-row is-on' : 'nb-row'}>
            <label className="check">
              <input
                type="checkbox"
                checked={!on}
                disabled={unavailable && !on}
                onChange={(e) => actions.setNewBuild(r.key, e.target.checked ? 0 : Math.max(step, Math.round(r.max * 0.1 / step) * step))}
              />
              No new {r.label}
            </label>
            {on && (
              <span className="nb-controls">
                <input type="range" min={0} max={r.max} step={step} value={Math.min(nb[r.key], r.max)} aria-label={`New ${r.label} in ${r.unit}`}
                  onChange={(e) => actions.setNewBuild(r.key, +e.target.value)} />
                <input type="number" min={0} max={r.max} step={step} value={r.unit === 'GW' ? nb[r.key] : Math.round(nb[r.key])}
                  aria-label={`New ${r.label} in ${r.unit}, exact value`}
                  onChange={(e) => actions.setNewBuild(r.key, Math.min(r.max, +e.target.value || 0))} />
                <span>{r.unit}</span>
              </span>
            )}
            <span className="nb-result">
              {on
                ? <>{r.unit === 'km²' ? `${formatInt(r.res.gw)} GW → ` : ''}<strong>{r.res.twh.toFixed(1)} TWh/yr</strong>{r.res.capped ? ' (capped at the remaining potential)' : ''}</>
                : unavailable
                  ? r.key === 'offshore' && !country.offshore ? 'no offshore potential' : 'no remaining potential at these assumptions'
                  : ''}
            </span>
          </div>
        );
      })}
    </section>
  );
}

/**
 * Before → after shares (dumbbell rows on one 0–100% axis): renewables and
 * fossil share of generation in the reference year, and after the plan; any
 * basket generation not replaced by new renewables is shown as its own share.
 */
function ShareShift({ shares, name }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-accent', 'color-rule']), []);
  const rows = [
    { label: 'Renewables', before: shares.before.renewables, after: shares.after.renewables, color: FUEL_BY_KEY.get('otherRe').color },
    { label: 'Fossil', before: shares.before.fossil, after: shares.after.fossil, color: FUEL_BY_KEY.get('coal').color },
    ...(shares.after.notReplaced > 0.0005 ? [{ label: 'Not replaced', before: 0, after: shares.after.notReplaced, color: tokens['color-accent'], gap: true }] : []),
  ];
  const ROW = 22;
  useEffect(() => {
    if (!width) return;
    const L = 92;
    const x = d3.scaleLinear().domain([0, 1]).range([L, width - 70]);
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', rows.length * ROW + 24);
    svg.selectAll('*').remove();
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${rows.length * ROW + 4})`)
      .call(d3.axisBottom(x).ticks(4, '%').tickSize(-(rows.length * ROW)).tickSizeOuter(0));
    rows.forEach((r, i) => {
      const y = i * ROW + ROW / 2 + 2;
      svg.append('text').attr('class', 'bal-label').attr('x', 0).attr('y', y).attr('dy', '0.35em').text(r.label);
      svg.append('line').attr('x1', x(r.before)).attr('x2', x(r.after)).attr('y1', y).attr('y2', y).attr('stroke', tokens['color-ink-muted']).attr('stroke-width', 2);
      if (!r.gap) svg.append('circle').attr('cx', x(r.before)).attr('cy', y).attr('r', 4.5).attr('fill', '#ffffff').attr('stroke', tokens['color-ink']).attr('stroke-width', 1.25);
      svg.append('circle').attr('cx', x(r.after)).attr('cy', y).attr('r', 5).attr('fill', r.color).attr('stroke', tokens['color-ink']).attr('stroke-width', 1);
      svg.append('text').attr('class', 'bal-value').attr('x', width - 66).attr('y', y).attr('dy', '0.35em')
        .text(r.gap ? `${(r.after * 100).toFixed(1)}%` : `${Math.round(r.before * 100)}% → ${Math.round(r.after * 100)}%`);
    });
  }, [width, shares]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = Math.round(shares.before.renewables * 100);
  const a = Math.round(shares.after.renewables * 100);
  return (
    <div ref={ref} className="balance-chart">
      <p className="shift-lede">
        Renewables: <strong>{b}%</strong> of {name}’s electricity in {REFERENCE_YEAR} → <strong>{a}%</strong> after the plan
        {shares.shortfallTwh > 0.05 && <>; <strong>{shares.shortfallTwh.toFixed(1)} TWh</strong> of the basket’s generation is not replaced by new renewables</>}.
      </p>
      <svg ref={svgRef} role="img" aria-label={`Renewables ${b}% before, ${a}% after; fossil ${Math.round(shares.before.fossil * 100)}% before, ${Math.round(shares.after.fossil * 100)}% after.`} />
      <p className="legend-note">
        Open dot = {REFERENCE_YEAR}, filled dot = after the plan. Assumes total generation stays at the {REFERENCE_YEAR} level: new renewables replace the basket first, any
        surplus displaces other fossil generation, any shortfall (“not replaced”) must come from imports, remaining plants, storage or lower demand.
      </p>
    </div>
  );
}
