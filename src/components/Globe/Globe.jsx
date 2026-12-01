/**
 * Globe view: world overview (T1, T3) + selection of the main country and the
 * comparison set (T4).
 *
 * ENCODING: fill = fossil share of electricity (OWID
 * fossil_fuels_electricity_share_pct) in 5 classes of a single-hue sequential
 * ramp. The year defaults to the reference year 2017 (the year of the plant-
 * level data) and can be changed with the slider, 2000 onward.
 *
 * React only provides the container, legend, tooltip, year control and keyboard
 * handling; drawing and pointer interaction are done by D3 in globeRenderer.js.
 * Reads:  selection.main / hovered / comparison
 * Writes: selectMain (click / Enter), toggleComparison (shift-click / Shift+Enter),
 *         setHovered (hover)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { useReducedMotion } from '../../hooks/useReducedMotion.js';
import { readTokens, SEQ_RAMP } from '../../design/tokens.js';
import { formatInt, formatMw } from '../../lib/format.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import Info from '../Info/Info.jsx';
import { createGlobe } from './globeRenderer.js';
import './Globe.css';

const TOKEN_NAMES = {
  ocean: 'color-ocean', oceanShade: 'color-ocean-shade', graticule: 'color-graticule',
  landNoData: 'color-land-nodata', hatch: 'color-hatch', borderLand: 'color-border-land',
  accent: 'color-accent', accentStrong: 'color-accent-strong', ink: 'color-ink',
  ruleStrong: 'color-rule-strong', halo: 'color-halo',
};

/** 5 equal classes of 20 percentage points: round numbers an official can quote. */
const CLASS_WIDTH = 20;
const classOfShare = (v) => (v == null ? -1 : Math.min(SEQ_RAMP.length - 1, Math.floor(Math.max(0, v) / CLASS_WIDTH)));
const classLabel = (i) => `${i * CLASS_WIDTH}–${(i + 1) * CLASS_WIDTH}%`;

export default function Globe() {
  const { globeFeatures, borders, countryById, fossilShare, meta } = useData();
  const { state, actions } = useSelection();
  const reducedMotion = useReducedMotion();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const globeRef = useRef(null);
  const { width, height } = useSize(wrapRef);
  const [tip, setTip] = useState(null); // { id, x, y }
  const [announce, setAnnounce] = useState('');
  const [year, setYear] = useState(meta.referenceYear);

  const yearIndex = fossilShare.years.indexOf(year);
  const shareOf = (id) => fossilShare.values[id]?.[yearIndex] ?? null;
  const shareRef = useRef(shareOf);
  shareRef.current = shareOf;

  function toggleCompare(id) {
    const c = countryById.get(id);
    if (!c) return;
    if (id === state.main) {
      setAnnounce(`${c.name} is the country being advised, so it cannot also be a comparison country.`);
      return;
    }
    const removing = state.comparison.includes(id);
    actions.toggleComparison(id);
    setAnnounce(`${c.name} ${removing ? 'removed from' : 'added to'} the comparison set.`);
  }

  // Latest callbacks for the renderer without recreating it.
  const cb = useRef({});
  cb.current = {
    onHover(id, x, y) {
      actions.setHovered(id);
      setTip(id ? { id, x, y } : null);
    },
    onSelect(id, { shiftKey } = {}) {
      if (shiftKey) toggleCompare(id);
      else actions.selectMain(id);
    },
    onInteractStart() {
      setTip(null);
    },
  };

  // Create the renderer once.
  useEffect(() => {
    const tokens = readTokens(Object.values(TOKEN_NAMES));
    const colors = Object.fromEntries(Object.entries(TOKEN_NAMES).map(([key, name]) => [key, tokens[name]]));
    colors.ramp = SEQ_RAMP;
    const globe = createGlobe(canvasRef.current, {
      features: globeFeatures,
      borders,
      classOf: (id) => classOfShare(shareRef.current(id)),
      colors,
      callbacks: {
        onHover: (...a) => cb.current.onHover(...a),
        onSelect: (...a) => cb.current.onSelect(...a),
        onInteractStart: () => cb.current.onInteractStart(),
      },
    });
    globeRef.current = globe;
    return () => globe.destroy();
  }, [globeFeatures, borders]);

  useEffect(() => globeRef.current?.resize(width, height), [width, height]);
  useEffect(() => globeRef.current?.setClasses((id) => classOfShare(shareRef.current(id))), [yearIndex]);

  useEffect(() => {
    globeRef.current?.setHighlight({ main: state.main, hovered: state.hovered, comparison: state.comparison });
  }, [state.main, state.hovered, state.comparison]);

  // Rotate to the main country whenever it changes, from ANY view.
  // The first rotation (e.g. from a #NLD link) jumps; later ones animate.
  const first = useRef(true);
  useEffect(() => {
    const c = state.main && countryById.get(state.main);
    if (c?.center && width) {
      globeRef.current.rotateTo(c.center, { animate: !first.current && !reducedMotion });
      first.current = false;
    }
  }, [state.main, countryById, reducedMotion, width]);

  function onKeyDown(e) {
    const g = globeRef.current;
    const step = e.shiftKey ? 30 : 10;
    const keys = {
      ArrowLeft: () => g.nudge(step, 0),
      ArrowRight: () => g.nudge(-step, 0),
      ArrowUp: () => g.nudge(0, -step),
      ArrowDown: () => g.nudge(0, step),
      '+': () => g.zoomBy(1.4),
      '=': () => g.zoomBy(1.4),
      '-': () => g.zoomBy(1 / 1.4),
      Enter: () => {
        const id = g.featureAtCenter();
        if (!id) return;
        if (e.shiftKey) toggleCompare(id);
        else actions.selectMain(id);
      },
    };
    if (!keys[e.key]) return;
    e.preventDefault();
    keys[e.key]();
    if (e.key === 'Enter' && e.shiftKey) return; // keep the compare announcement
    // Keyboard users get the same details as hover, for the country at the centre.
    const id = g.featureAtCenter();
    actions.setHovered(id);
    const [x, y] = g.centerScreenPoint();
    setTip(id ? { id, x, y } : null);
    setAnnounce(id ? describe(countryById.get(id), shareOf(id), year) : 'Ocean');
  }

  // Overview first: large before a country is chosen, a small inset after (D63).
  const compact = !!state.main && !state.presenting;
  const hovered = tip && countryById.get(tip.id);
  const mainName = state.main ? countryById.get(state.main)?.name : null;

  const label = useMemo(
    () =>
      `Globe of ${globeFeatures.length} countries, shaded by fossil share of electricity in ${year}. ${mainName ? `Advising: ${mainName}. ` : ''}` +
      'Drag to rotate, scroll to zoom, click a country to advise it, shift-click to add it to the comparison. ' +
      'Keyboard: arrow keys rotate, plus and minus zoom, Enter selects the country at the centre, Shift+Enter adds it to the comparison.',
    [globeFeatures.length, mainName, year],
  );

  return (
    <section className={compact ? 'panel globe-panel is-compact' : 'panel globe-panel'} aria-labelledby="globe-title">
      <header className="panel-header">
        <h2 id="globe-title" className="panel-title">World overview</h2>
      </header>
      <div className="globe-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="globe-canvas"
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setTip(null);
            actions.setHovered(null);
          }}
        />
      </div>

      {compact ? (
        <div className="globe-legend is-compact" role="group" aria-labelledby="globe-legend-title">
          <span id="globe-legend-title" className="legend-title">
            Fossil share {year}
            <Info label="About the globe">
              Shaded by fossil share of electricity in {year}; solid outline = country being advised, dashed = comparison. Source: Our World in Data (Ember, Energy Institute).
            </Info>
          </span>
          <div className="ramp-strip" aria-label={`Colour classes: ${SEQ_RAMP.map((_, i) => classLabel(i)).join(', ')}`} role="img">
            {SEQ_RAMP.map((c) => <span key={c} style={{ background: c }} />)}
          </div>
          <div className="ramp-strip-ticks" aria-hidden="true"><span>0%</span><span>100%</span></div>
          <input
            type="range"
            className="year-slider"
            min={meta.owid.firstYear}
            max={meta.owid.lastYear}
            step={1}
            value={year}
            onChange={(e) => setYear(+e.target.value)}
            aria-label={`Year of the fossil share shown on the globe (${meta.owid.firstYear} to ${meta.owid.lastYear})`}
          />
        </div>
      ) : (
      <div className="globe-legend" role="group" aria-labelledby="globe-legend-title">
        <div className="globe-legend-head">
          <span id="globe-legend-title" className="legend-title">
            Fossil share of electricity <span className="legend-channel">lightness</span>
          </span>
          <label className="year-control">
            <span className="year-value">{year}</span>
            <input
              type="range"
              min={meta.owid.firstYear}
              max={meta.owid.lastYear}
              step={1}
              value={year}
              onChange={(e) => setYear(+e.target.value)}
              aria-label={`Year of the fossil share shown on the globe (${meta.owid.firstYear} to ${meta.owid.lastYear})`}
            />
            {year !== meta.referenceYear && (
              <button type="button" className="link-button" onClick={() => setYear(meta.referenceYear)}>
                back to {meta.referenceYear}
              </button>
            )}
          </label>
        </div>
        <ul className="ramp" aria-label="Colour classes">
          {SEQ_RAMP.map((c, i) => (
            <li key={c}>
              <span className="ramp-swatch" style={{ background: c }} aria-hidden="true" />
              {classLabel(i)}
            </li>
          ))}
          <li>
            <span className="ramp-swatch is-nodata" aria-hidden="true" />
            No data
          </li>
        </ul>
        <ul className="outline-legend" aria-label="Outlines">
          <li><span className="outline-swatch is-main" aria-hidden="true" />Country being advised</li>
          <li><span className="outline-swatch is-compare" aria-hidden="true" />Comparison</li>
        </ul>
        <p className="legend-note globe-source">Source: Our World in Data (Ember, Energy Institute)</p>
      </div>
      )}

      <p className="sr-only" aria-live="polite">{announce}</p>
      {hovered && (
        <Tooltip x={tip.x} y={tip.y}>
          <div className="tooltip-title">{hovered.name}</div>
          <TooltipRow label={`Fossil share ${year}`} muted={shareOf(hovered.iso3) == null}>
            {shareOf(hovered.iso3) == null ? 'no data' : `${Math.round(shareOf(hovered.iso3))}% of electricity`}
          </TooltipRow>
          {hovered.plants > 0 ? (
            <>
              <TooltipRow label="Power plants">{formatInt(hovered.plants)}</TooltipRow>
              <TooltipRow label="Total capacity">{formatMw(hovered.mw)}</TooltipRow>
            </>
          ) : (
            <TooltipRow label="Power plants" muted>none in database</TooltipRow>
          )}
          {(hovered.iso3 === state.main || state.comparison.includes(hovered.iso3)) && (
            <div className="tooltip-note">{hovered.iso3 === state.main ? 'Country being advised' : 'In comparison'}</div>
          )}
        </Tooltip>
      )}
    </section>
  );
}

function describe(c, share, year) {
  if (!c) return '';
  const s = share == null ? `no fossil-share data for ${year}` : `${Math.round(share)}% fossil electricity in ${year}`;
  const p = c.plants > 0 ? `${formatInt(c.plants)} plants, ${formatMw(c.mw)}` : 'no plants in the database';
  return `${c.name}: ${s}; ${p}. Enter to advise, Shift+Enter to compare.`;
}
