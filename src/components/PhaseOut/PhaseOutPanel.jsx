/**
 * Phase-out plan (M4, D69): a scenario of RETIREMENTS (map click, plant search,
 * fuel shortcuts; restore one or all) and PROPOSED plants (name, technology,
 * MW, assumed CF, placed on the map), compared on the 2017 baseline.
 * Earlier header notes (M4):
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
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useData, useOwid, usePlants, useRenewables } from '../../state/data.jsx';
import { computePotential } from '../../data/potential.js';
import { TECHNOLOGIES, TECH_BY_KEY, demandGap, headroom, matchCf, mwFor, planBalance, proposalTwh, techColor } from '../../data/plan.js';
import { FUEL_GROUPS } from '../../data/fuel.js';
import { REFERENCE_YEAR } from '../../data/derive.js';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { generationForTotals, plantAge } from '../../data/derive.js';
import { coverage, summarizeBasket, systemBalance } from '../../data/basket.js';
import { formatInt, formatLonLat, formatMw, formatPct, formatTwh, plural } from '../../lib/format.js';
import Info from '../Info/Info.jsx';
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
  const ids = useMemo(() => new Set(state.basket.filter((b) => b.iso3 === iso3).map((b) => b.id)), [state.basket, iso3]);
  const retired = useMemo(() => plants.filter((p) => ids.has(p.id)), [plants, ids]);
  const proposals = state.proposals[iso3] ?? [];
  const summary = useMemo(() => summarizeBasket(retired, country, owid), [retired, country, owid]);
  const plan = planBalance(retired, proposals, owidAt);
  const room = headroom(potential, { solar: owidAt('solarTwh'), wind: owidAt('windTwh') }, proposals);
  const cov = useMemo(() => coverage(country, owid), [country, owid]);
  const fossilByGroup = useMemo(
    () => FUEL_GROUPS.filter((g) => g.kind === 'fossil').map((g) => ({ ...g, ids: plants.filter((p) => p.group === g.key).map((p) => p.id) })).filter((g) => g.ids.length),
    [plants],
  );
  const balance = useMemo(() => systemBalance(owid), [owid]);
  const demand = balance?.demand ?? null;
  const empty = !retired.length && !proposals.length;

  return (
    <div className={presenting ? 'phaseout is-presenting' : 'phaseout'}>
      {!presenting && (
        <section className="phaseout-section plan-retire" aria-label="Retire plants">
          <h3 className="legend-title">Retire plants</h3>
          <PlantFinder plants={plants} ids={ids} iso3={iso3} actions={actions} />
          {fossilByGroup.length > 0 && (
            <div className="quick-add" role="group" aria-label="Retire all plants of one fuel">
              <span>All:</span>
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
                <button type="button" className="chip-button" onClick={() => actions.addManyToBasket(fossilByGroup.flatMap((g) => g.ids), iso3)}>
                  All fossil
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {empty && !presenting ? (
        <p className="phaseout-intro">No plants retired or proposed yet</p>
      ) : (
        <>
          <dl className="kpis plan-kpis" aria-label="Plan balance">
            <div>
              <dt>Retired capacity</dt>
              <dd>{formatMw(plan.retiredMw)}</dd>
              <dd className="kpi-sub">{plural(retired.length, 'plant')} · {pct(summary.shareOfFossilCapacity)} of fossil</dd>
            </div>
            <div>
              <dt>
                Generation lost ({REFERENCE_YEAR})
                {summary.overNational.length > 0 && (
                  <Info label="Retired generation exceeds the national total">
                    {summary.overNational.map((f) => `${f.label}: ${f.basketTwh.toFixed(1)} TWh retired vs. ${f.nationalTwh.toFixed(1)} TWh national (OWID)`).join('; ')}.
                    Plant-level values (partly WRI estimates) exceed the national figure, so read the balance as approximate.
                  </Info>
                )}
              </dt>
              <dd>
                {formatTwh(plan.lostTwh * 1000)}
                {summary.overNational.length > 0 && <span className="kpi-flag"> ⚠ above national</span>}
              </dd>
              <dd className="kpi-sub">
                <span className="kpi-pair"><span className="badge is-reported">Reported</span> {formatTwh(plan.lost.reported * 1000)}</span>{' '}
                <span className="kpi-pair"><span className="badge is-estimated">Estimated</span> {formatTwh(plan.lost.estimated * 1000)}</span>
              </dd>
            </div>
            <div>
              <dt>Added capacity</dt>
              <dd>{formatMw(plan.added.mw)}</dd>
              <dd className="kpi-sub">{plural(proposals.length, 'proposed plant')}</dd>
            </div>
            <div>
              <dt>New generation</dt>
              <dd>{formatTwh(plan.added.twh * 1000)}<span className="kpi-unit">/yr</span></dd>
              <dd className="kpi-sub">MW × CF × 8,760 h</dd>
            </div>
            <div className={plan.net < -0.05 ? 'is-shortfall' : ''}>
              <dt>{plan.net < -0.05 ? 'Output shortfall' : plan.net > 0.05 ? 'Output surplus' : 'Output balance'}</dt>
              <dd>{formatTwh(Math.abs(plan.net) * 1000)}<span className="kpi-unit">/yr</span></dd>
              <dd className="kpi-sub">new vs. retired output</dd>
            </div>
            <div>
              <dt>National generation</dt>
              <dd>{plan.generation.before == null ? '–' : `${formatInt(plan.generation.before)} → ${formatInt(plan.generation.after)}`}<span className="kpi-unit"> TWh</span></dd>
              <dd className="kpi-sub">
                {demand == null || plan.generation.after == null
                  ? `${REFERENCE_YEAR} → after the plan`
                  : plan.generation.after < demand - 0.05
                    ? <span className="kpi-flag-inline">demand {formatInt(demand)} · gap {(demand - plan.generation.after).toFixed(1)}</span>
                    : `demand ${formatInt(demand)} · covered`}
              </dd>
            </div>
          </dl>
          {(plan.lost.missing > 0 || plan.lost.capped > 0) && (
            <p className="legend-note">
              {[
                plan.lost.missing > 0 && `⚠ ${plural(plan.lost.missing, 'retired plant')} without ${REFERENCE_YEAR} generation (not in TWh)`,
                plan.lost.capped > 0 && `⚠ ${plan.lost.capped} ${plan.lost.capped === 1 ? 'value' : 'values'} capped at 100% CF`,
              ].filter(Boolean).join(' · ')}
            </p>
          )}
        </>
      )}

      {!presenting && (
        <MatchDemand iso3={iso3} country={country} plants={plants} proposals={proposals} gap={demandGap(plan, demand)} missing={plan.lost.missing}
          offshoreCf={state.assumptions.offshore.cf} actions={actions} />
      )}
      {!presenting && <ProposalSection iso3={iso3} proposals={proposals} room={room} placement={state.placement} actions={actions} country={country} />}

      {!empty && (
        <section className="phaseout-section">
          <h3 className="legend-title">
            Energy balance <span className="legend-channel">annual TWh, {REFERENCE_YEAR} baseline</span>
            <Info label="What this chart does and does not show">
              Annual energy only: solar and wind vary by hour and season, so replacing fossil plants also needs storage, grid capacity and backup.
              After the plan = {REFERENCE_YEAR} national generation − retired + proposed output; a shortfall must come from imports, remaining plants or lower demand.
            </Info>
          </h3>
          {plan.renewablesShare && (
            <p className="shift-lede">
              Renewables share: <strong>{Math.round(plan.renewablesShare.before * 100)}% → {Math.round(plan.renewablesShare.after * 100)}%</strong>
              {plan.fossilShare && <> · fossil <strong>{Math.round(plan.fossilShare.before * 100)}% → {Math.round(plan.fossilShare.after * 100)}%</strong></>}
              {plan.gapShare > 0.005 && <> · not covered <strong>{Math.round(plan.gapShare * 100)}%</strong></>}
            </p>
          )}
          <BalanceCheck lost={plan.lost} added={plan.added} demand={demand} />
        </section>
      )}

      {!presenting && retired.length > 0 && (
        <section className="phaseout-section basket-list-section">
          <h3 className="legend-title">
            Retired plants ({retired.length}){' '}
            <button type="button" className="link-button" onClick={() => actions.clearBasket(iso3)}>restore all</button>
          </h3>
          <ul className="basket-list">
            {retired.map((p) => {
              const g = generationForTotals(p);
              const age = plantAge(p);
              return (
                <li key={p.id} onPointerEnter={() => actions.setHoveredPlant(p.id)} onPointerLeave={() => actions.setHoveredPlant(null)}>
                  <span className="swatch" style={{ background: FUEL_BY_KEY.get(p.group).color }} aria-hidden="true" />
                  <span className="basket-name" title={p.name}>{p.name}</span>
                  <span className="basket-meta">
                    {formatMw(p.mw)} · {age == null ? 'age unknown' : age < 0 ? 'after 2017' : `${age} yr`} ·{' '}
                    {g.gwh == null ? <span className="kpi-flag">⚠ no {REFERENCE_YEAR} data</span> : `${formatInt(g.gwh)} GWh`}
                    {g.source === 'estimated' && <abbr className="est" title="Estimated by WRI">E</abbr>}
                  </span>
                  <button type="button" className="link-button restore" aria-label={`Restore ${p.name}`} onClick={() => actions.removeFromBasket(p.id)}>restore</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!presenting && <section className="phaseout-section">
        <h3 className="legend-title">Remaining capacity by fuel <span className="legend-channel">bar = remaining · outline = retired</span></h3>
        <RemainingBars rows={summary.remaining} />
      </section>}

      {!presenting && <section className="phaseout-section">
        <h3 className="legend-title">System balance, {REFERENCE_YEAR} <span className="legend-channel">TWh · Our World in Data</span></h3>
        {balance ? <BalanceChart balance={balance} basketTwh={plan.lostTwh} note={!presenting} /> : <p className="legend-note">No OWID electricity data for {country.name}.</p>}
      </section>}

      {!presenting && <section className="phaseout-section coverage-indicator" aria-live="polite">
        <h3 className="legend-title">Database coverage <span className="legend-channel">{REFERENCE_YEAR} generation</span></h3>
        {cov ? (
          <p>
            <strong>{pct(cov.ratio)}</strong> ({formatTwh(cov.reported * 1000 + cov.estimated * 1000)} of {formatTwh(cov.national * 1000)}) · reported only {pct(cov.reportedRatio)}
          </p>
        ) : (
          <p className="legend-note">Not available</p>
        )}
      </section>}
    </div>
  );
}

/** Find plants by name or fuel and retire / restore them (T2). */
function PlantFinder({ plants, ids, iso3, actions }) {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const matches = useMemo(() => {
    if (term.length < 2) return [];
    return plants.filter((p) => p.name.toLowerCase().includes(term) || FUEL_BY_KEY.get(p.group).label.toLowerCase().startsWith(term) || p.fuel.toLowerCase().startsWith(term));
  }, [plants, term]);
  const shown = matches.slice(0, 6); // plants arrive sorted by capacity, largest first
  const notRetired = matches.filter((p) => !ids.has(p.id));
  return (
    <div className="plant-finder">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a plant by name or fuel" aria-label="Find plants to retire by name or fuel" />
      {term.length >= 2 && (
        <div className="finder-results" aria-live="polite">
          {!matches.length && <p className="legend-note">No matching plants</p>}
          <ul>
            {shown.map((p) => {
              const on = ids.has(p.id);
              return (
                <li key={p.id} onPointerEnter={() => actions.setHoveredPlant(p.id)} onPointerLeave={() => actions.setHoveredPlant(null)}>
                  <span className="swatch" style={{ background: FUEL_BY_KEY.get(p.group).color }} aria-hidden="true" />
                  <span className="basket-name" title={p.name}>{p.name}</span>
                  <span className="basket-meta">{formatMw(p.mw)}</span>
                  <button type="button" className={on ? 'link-button restore' : 'link-button'} onClick={() => actions.toggleBasket(p.id, iso3)}>
                    {on ? 'restore' : 'retire'}
                  </button>
                </li>
              );
            })}
          </ul>
          {matches.length > shown.length && (
            <p className="legend-note">
              +{formatInt(matches.length - shown.length)} more ·{' '}
              <button type="button" className="link-button" disabled={!notRetired.length} onClick={() => actions.addManyToBasket(notRetired.map((p) => p.id), iso3)}>
                retire all {formatInt(matches.length)}
              </button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * "Add plant to match demand" (D70): one choice (technology), one click. The
 * plant is named automatically, gets an estimated CF (2017 fleet, Potential tab
 * for offshore, or a labelled assumption) and exactly the MW that covers the
 * 2017 demand gap left by the plan. It counts at once; a site is optional.
 */
function MatchDemand({ iso3, country, plants, proposals, gap, missing, offshoreCf, actions }) {
  const [tech, setTech] = useState('solar');
  const est = useMemo(() => matchCf(tech, plants, offshoreCf, country.name), [tech, plants, offshoreCf, country.name]);
  const t = TECH_BY_KEY.get(tech);
  const ok = gap != null && gap.gap > 0.005 && est.cf > 0;
  const mw = ok ? mwFor(gap.gap, est.cf) : null;
  return (
    <section className="phaseout-section match-demand" aria-label="Add plant to match demand">
      <h3 className="legend-title">Match demand</h3>
      <p className="match-gap">
        {gap == null
          ? 'No 2017 demand or generation data for this country'
          : gap.gap > 0.005
            ? <>Demand gap <strong>{gap.gap.toFixed(1)} TWh/yr</strong> <span className="muted">(2017 demand {formatInt(gap.demand)} − generation after the plan {formatInt(gap.after)})</span></>
            : <>No demand gap <span className="muted">(generation after the plan {formatInt(gap.after)} ≥ 2017 demand {formatInt(gap.demand)} TWh)</span></>}
      </p>
      <div className="match-row">
        <select value={tech} onChange={(e) => setTech(e.target.value)} aria-label="Technology of the demand-matching plant">
          {TECHNOLOGIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        <button
          type="button"
          className="chip-button is-primary"
          disabled={!ok}
          onClick={() => {
            const n = proposals.filter((p) => p.name.includes('(demand match')).length + 1;
            actions.addProposal(iso3, { name: `${t.label} (demand match ${n})`, tech, mw: Math.round(mw * 10) / 10, cf: est.cf, cfSource: est.source, cfKind: est.kind });
          }}
        >
          Add plant to match demand
        </button>
      </div>
      {ok && (
        <p className="legend-note">
          ≈ <strong>{formatMw(mw)}</strong> at CF {(est.cf * 100).toFixed(1)}% · {est.kind === 'assumption' ? <span className="kpi-flag">{est.source}</span> : est.source}
        </p>
      )}
      {missing > 0 && (
        <p className="legend-note kpi-flag">⚠ {plural(missing, 'retired plant')} without {REFERENCE_YEAR} generation: the gap uses available records only</p>
      )}
    </section>
  );
}

/** Proposed new plants: the form, the placement state and the list (D69). */
function ProposalSection({ iso3, proposals, room, placement, actions, country }) {
  const [tech, setTech] = useState('solar');
  const [name, setName] = useState('');
  const [mw, setMw] = useState(100);
  const [cf, setCf] = useState(Math.round(TECH_BY_KEY.get('solar').cf * 100));
  const placingHere = placement?.iso3 === iso3;
  const valid = mw > 0 && cf > 0 && cf <= 100;
  const t = TECH_BY_KEY.get(tech);
  const twh = valid ? (mw * (cf / 100) * 8760) / 1e6 : null;
  return (
    <section className="phaseout-section proposals" aria-label="Proposed plants">
      <h3 className="legend-title">Proposed plants</h3>
      <form
        className="proposal-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || placingHere) return;
          const n = proposals.filter((p) => p.tech === tech).length + 1;
          actions.startPlacement(iso3, { name: name.trim() || `${t.label} ${n}`, tech, mw: +mw, cf: cf / 100 });
          setName('');
        }}
      >
        <label className="pf-name"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${t.label} ${proposals.filter((p) => p.tech === tech).length + 1}`} maxLength={60} /></label>
        <label className="pf-tech">
          <span>Technology</span>
          <select value={tech} onChange={(e) => { setTech(e.target.value); setCf(Math.round(TECH_BY_KEY.get(e.target.value).cf * 100)); }}>
            {TECHNOLOGIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
        <label className="pf-num"><span>Capacity (MW)</span><input type="number" min={1} step={1} value={mw} onChange={(e) => setMw(+e.target.value)} /></label>
        <label className="pf-num"><span>Capacity factor (%)</span><input type="number" min={1} max={100} step={1} value={cf} onChange={(e) => setCf(+e.target.value)} /></label>
        <div className="pf-actions">
          <span className="pf-preview">{twh != null ? `${twh.toFixed(2)} TWh/yr` : 'check MW and CF'}</span>
          <button type="submit" className="chip-button is-primary" disabled={!valid || placingHere}>Add plant</button>
        </div>
      </form>
      {placingHere && (
        <p className="placing-note" role="status">
          Placing <strong>{placement.draft.name}</strong> on the map
          <button type="button" className="link-button" onClick={actions.cancelPlacement}>cancel</button>
        </p>
      )}
      {proposals.length > 0 && (
        <ul className="basket-list proposal-list">
          {proposals.map((p) => {
            const tk = TECH_BY_KEY.get(p.tech);
            const flagged = tk.resource && room[tk.resource]?.exceeds;
            return (
              <li key={p.id}>
                <span className="diamond" style={{ background: techColor(p.tech) }} aria-hidden="true" />
                <span className="basket-name" title={p.name}>{p.name}</span>
                <span className="basket-meta">
                  {tk.label} · {formatMw(p.mw)} · CF {Math.round(p.cf * 100)}% · <strong>{proposalTwh(p).toFixed(2)} TWh/yr</strong>
                  <br />
                  {p.lon == null ? (
                    <>
                      <span className="muted">no site yet</span>{' '}
                      <button type="button" className="link-button" disabled={!!placement}
                        onClick={() => actions.startPlacement(iso3, { name: p.name, tech: p.tech, mw: p.mw, cf: p.cf }, p.id)}>
                        Place on map
                      </button>
                    </>
                  ) : (
                    <>{formatLonLat([p.lon, p.lat])}{p.offshore ? ' (schematic, offshore)' : ''}</>
                  )}
                  {p.cfSource && <span className="muted" title={p.cfSource}> · CF: {p.cfKind === 'fleet' ? '2017 fleet' : p.cfKind === 'potential' ? 'Potential tab' : 'assumption'}</span>}
                  {flagged && <span className="kpi-flag" title={`Proposed ${tk.resource === 'solar' ? 'solar' : tk.resource === 'offshore' ? 'offshore wind' : 'onshore wind'} exceeds the estimated headroom (Potential tab)`}> ⚠ above headroom</span>}
                </span>
                <button type="button" className="chip-remove" aria-label={`Remove proposal ${p.name}`} onClick={() => actions.removeProposal(iso3, p.id)}>×</button>
              </li>
            );
          })}
        </ul>
      )}
      {country.offshore == null && tech === 'offshore' && <p className="legend-note">No offshore potential in the data for this country</p>}
    </section>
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
      {note && <p className="legend-note">Net imports: right of 0 = importer · hatched left = exporter</p>}
    </div>
  );
}

/**
 * Energy balance (D69): generation lost from the retired plants (2017; reported
 * solid, WRI-estimated hatched) against the proposed plants' annual output
 * (stacked by technology, fuel colours), on one linear TWh axis with demand.
 */
function BalanceCheck({ lost, added, demand }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const { width } = useSize(ref);
  const tokens = useMemo(() => readTokens(['color-ink', 'color-ink-muted', 'color-surface']), []);
  const lostTwh = lost.reported + lost.estimated;
  const ROW = 26;
  const LABEL = 112;
  const VALUE = 78;
  useEffect(() => {
    if (!width) return;
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', 2 * ROW + 48);
    svg.selectAll('*').remove();
    const xMax = Math.max(demand ? demand * 1.1 : 0, lostTwh * 1.15, added.twh * 1.15, 1);
    const x = d3.scaleLinear().domain([0, xMax]).nice().range([LABEL, width - VALUE]);
    const top = 16;
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${top + 2 * ROW})`).call(d3.axisBottom(x).ticks(4).tickSize(-(2 * ROW)).tickSizeOuter(0));
    svg.append('text').attr('class', 'ax-title').attr('x', width - VALUE).attr('y', top + 2 * ROW + 30).attr('text-anchor', 'end').text('TWh per year');
    const H = ROW - 8;
    const label = (i, t) => svg.append('text').attr('class', 'bal-label').attr('x', 0).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(t);
    const value = (i, t) => svg.append('text').attr('class', 'bal-value').attr('x', width - VALUE + 4).attr('y', top + i * ROW + ROW / 2).attr('dy', '0.35em').text(t);
    const seg = (i, from, to, fill, opts = {}) => {
      const x0 = x(from);
      const x1 = x(to);
      if (x1 <= x0) return;
      svg.append('rect').attr('x', x0).attr('y', top + i * ROW + 4).attr('height', H).attr('width', x1 - x0)
        .attr('fill', fill).attr('stroke', opts.stroke ?? tokens['color-surface']).attr('stroke-width', opts.sw ?? 0.75).attr('stroke-dasharray', opts.dash ?? null);
    };
    label(0, 'Retired plants');
    seg(0, 0, lost.reported, tokens['color-ink-muted']);
    seg(0, lost.reported, lostTwh, 'url(#est-hatch)', { stroke: tokens['color-ink-muted'], sw: 1, dash: '3 2' });
    value(0, `${lostTwh.toFixed(1)} TWh`);
    label(1, 'Proposed plants');
    let acc = 0;
    for (const t of TECHNOLOGIES) {
      const v = added.byTech[t.key] ?? 0;
      if (!v) continue;
      seg(1, acc, acc + v, techColor(t.key), t.key === 'offshore' ? { stroke: tokens['color-ink-muted'], dash: '2 2' } : {});
      acc += v;
    }
    value(1, `${added.twh.toFixed(1)} TWh`);
    if (demand) {
      svg.append('line').attr('x1', x(demand)).attr('x2', x(demand)).attr('y1', top - 2).attr('y2', top + 2 * ROW).attr('stroke', tokens['color-ink']).attr('stroke-width', 2);
      svg.append('text').attr('class', 'bal-value').attr('x', x(demand)).attr('y', top - 5).attr('text-anchor', 'middle').text(`demand ${Math.round(demand)} TWh`);
    }
  }, [width, lost, lostTwh, added, demand, tokens]);
  return (
    <div ref={ref} className="balance-chart">
      <svg ref={svgRef} role="img" aria-label={`Retired plants generated ${lostTwh.toFixed(1)} TWh in 2017; proposed plants would generate ${added.twh.toFixed(1)} TWh per year; demand ${demand == null ? 'unknown' : Math.round(demand)} TWh.`}>
        <defs>
          <pattern id="est-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#6a6e76" strokeWidth="1.2" />
          </pattern>
        </defs>
      </svg>
      <p className="legend-note">Retired: solid = reported, hatched = estimated · proposed: fuel colour, offshore dashed</p>
    </div>
  );
}
