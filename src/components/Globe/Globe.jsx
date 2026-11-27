/**
 * Globe view: overview of all countries + selection of the main country.
 *
 * React only provides the container, legend, tooltip and keyboard handling;
 * all drawing and pointer interaction is done by D3 in globeRenderer.js.
 * Reads:  selection.main / hovered / comparison
 * Writes: selectMain (click / Enter), setHovered (hover)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { useReducedMotion } from '../../hooks/useReducedMotion.js';
import { readTokens } from '../../design/tokens.js';
import { formatInt, formatMw } from '../../lib/format.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import { createGlobe } from './globeRenderer.js';
import './Globe.css';

const TOKEN_NAMES = {
  ocean: 'color-ocean', oceanShade: 'color-ocean-shade', graticule: 'color-graticule',
  land: 'color-land', landHover: 'color-land-hover', landNoData: 'color-land-nodata',
  hatch: 'color-hatch', borderLand: 'color-border-land', accent: 'color-accent',
  accentStrong: 'color-accent-strong', ink: 'color-ink', ruleStrong: 'color-rule-strong',
};

export default function Globe() {
  const { globeFeatures, borders, countryById } = useData();
  const { state, actions } = useSelection();
  const reducedMotion = useReducedMotion();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const globeRef = useRef(null);
  const { width, height } = useSize(wrapRef);
  const [tip, setTip] = useState(null); // { id, x, y }
  const [announce, setAnnounce] = useState('');

  // Latest callbacks for the renderer without recreating it.
  const cb = useRef({});
  cb.current = {
    onHover(id, x, y) {
      actions.setHovered(id);
      setTip(id ? { id, x, y } : null);
    },
    onSelect(id) {
      // Shift-click is reserved for adding comparison countries (next milestone):
      // the state already supports it via actions.toggleComparison(id).
      actions.selectMain(id);
    },
    onInteractStart() {
      setTip(null);
    },
  };

  // Create the renderer once.
  useEffect(() => {
    const tokens = readTokens(Object.values(TOKEN_NAMES));
    const colors = Object.fromEntries(Object.entries(TOKEN_NAMES).map(([key, name]) => [key, tokens[name]]));
    const globe = createGlobe(canvasRef.current, {
      features: globeFeatures,
      borders,
      hasData: (id) => (countryById.get(id)?.plants ?? 0) > 0,
      colors,
      callbacks: {
        onHover: (...a) => cb.current.onHover(...a),
        onSelect: (...a) => cb.current.onSelect(...a),
        onInteractStart: () => cb.current.onInteractStart(),
      },
    });
    globeRef.current = globe;
    return () => globe.destroy();
  }, [globeFeatures, borders, countryById]);

  useEffect(() => globeRef.current?.resize(width, height), [width, height]);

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
        if (id) actions.selectMain(id);
      },
    };
    if (!keys[e.key]) return;
    e.preventDefault();
    keys[e.key]();
    // Keyboard users get the same details as hover, for the country at the centre.
    const id = g.featureAtCenter();
    actions.setHovered(id);
    const [x, y] = g.centerScreenPoint();
    setTip(id ? { id, x, y } : null);
    setAnnounce(id ? describe(countryById.get(id)) : 'Ocean');
  }

  const hovered = tip && countryById.get(tip.id);
  const mainName = state.main ? countryById.get(state.main)?.name : null;

  const label = useMemo(
    () =>
      `Globe of ${globeFeatures.length} countries and territories. ${mainName ? `Selected: ${mainName}. ` : ''}` +
      'Drag to rotate, scroll to zoom, click a country to select it. ' +
      'Keyboard: arrow keys rotate, plus and minus zoom, Enter selects the country at the centre.',
    [globeFeatures.length, mainName],
  );

  return (
    <section className="panel globe-panel" aria-labelledby="globe-title">
      <header className="panel-header">
        <h2 id="globe-title" className="panel-title">World overview</h2>
        <p className="panel-hint">Drag to rotate · scroll to zoom · click to select</p>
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
      <ul className="globe-legend" aria-label="Globe legend">
        <li><span className="legend-swatch is-selected" aria-hidden="true" />Selected country</li>
        <li><span className="legend-swatch is-data" aria-hidden="true" />Plants in database</li>
        <li><span className="legend-swatch is-nodata" aria-hidden="true" />No data</li>
      </ul>
      <p className="sr-only" aria-live="polite">{announce}</p>
      {hovered && (
        <Tooltip x={tip.x} y={tip.y}>
          <div className="tooltip-title">{hovered.name}</div>
          {hovered.plants > 0 ? (
            <>
              <TooltipRow label="Power plants">{formatInt(hovered.plants)}</TooltipRow>
              <TooltipRow label="Total capacity">{formatMw(hovered.mw)}</TooltipRow>
              {hovered.iso3 !== state.main && <div className="tooltip-note">Click to select</div>}
            </>
          ) : (
            <TooltipRow label="Power plants" muted>no data</TooltipRow>
          )}
        </Tooltip>
      )}
    </section>
  );
}

function describe(c) {
  if (!c) return '';
  return c.plants > 0 ? `${c.name}: ${formatInt(c.plants)} plants, ${formatMw(c.mw)}. Press Enter to select.` : `${c.name}: no data.`;
}
