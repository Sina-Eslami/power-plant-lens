/**
 * Globe view: world overview (T1, T3) + selection of the main country and the
 * comparison set (T4).
 *
 * The world overview shades countries in five classes by OWID fossil
 * electricity share or reference-year grid carbon intensity.
 *
 * React only provides the container, legend, tooltip, year control and keyboard
 * handling; drawing and pointer interaction are done by D3 in globeRenderer.js.
 * Reads:  selection.main / hovered / comparison
 * Writes: selectMain (click / Enter), toggleComparison (shift-click / Shift+Enter),
 *         setHovered (hover)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { useReducedMotion } from '../../hooks/useReducedMotion.js';
import { readTokens, SEQ_RAMP } from '../../design/tokens.js';
import { formatInt, formatMw } from '../../lib/format.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import { createGlobe } from './globeRenderer.js';
import { createGlobeLayers } from './globeLayers.js';
import './Globe.css';

const TOKEN_NAMES = {
  ocean: 'color-ocean', oceanShade: 'color-ocean-shade', graticule: 'color-graticule',
  landNoData: 'color-land-nodata', hatch: 'color-hatch', borderLand: 'color-border-land',
  landNeutral: 'color-map-neighbour', landFocus: 'color-map-focus', borderNeutral: 'color-map-neighbour-edge',
  accent: 'color-accent', accentStrong: 'color-accent-strong', ink: 'color-ink',
  ruleStrong: 'color-rule-strong', halo: 'color-halo',
};

const FOSSIL_CLASS_WIDTH = 20;
const CARBON_CLASS_WIDTH = 200;
const CARBON_UNIT = 'gCO₂e/kWh';
const FOSSIL_TITLE = 'Fossil share of electricity';
const CARBON_TITLE = 'Grid carbon intensity';
const valueClass = (value, width) => Number.isFinite(value)
  ? Math.min(SEQ_RAMP.length - 1, Math.floor(Math.max(0, value) / width))
  : -1;

function classLabel(i, carbon) {
  if (!carbon) return `${i * FOSSIL_CLASS_WIDTH}–${(i + 1) * FOSSIL_CLASS_WIDTH}%`;
  const low = i * CARBON_CLASS_WIDTH;
  const high = low + CARBON_CLASS_WIDTH;
  if (i === 0) return `<${high}`;
  return i === SEQ_RAMP.length - 1 ? `≥${low}` : `${low}–<${high}`;
}

export default function Globe({ embedded = false, hidden = false, layerBridge }) {
  const { globeFeatures, globeLand, borders, featureById, countryById, fossilShare, meta } = useData();
  const { state, actions } = useSelection();
  const reducedMotion = useReducedMotion();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const globeRef = useRef(null);
  const layersRef = useRef(null);
  const { width, height } = useSize(wrapRef);
  const [tip, setTip] = useState(null); // { id, x, y }
  const [announce, setAnnounce] = useState('');
  const [year, setYear] = useState(meta.referenceYear);
  const [carbon, setCarbon] = useState(false);
  const [resourceValue, setResourceValue] = useState(null);

  const yearIndex = fossilShare.years.indexOf(year);
  const shareOf = useCallback((id) => fossilShare.values[id]?.[yearIndex] ?? null, [fossilShare, yearIndex]);
  const hasCarbon = useMemo(() => globeFeatures.some(({ id }) =>
    Number.isFinite(countryById.get(id)?.carbonIntensity)), [globeFeatures, countryById]);
  const classOf = useCallback((id) => carbon
    ? valueClass(countryById.get(id)?.carbonIntensity, CARBON_CLASS_WIDTH)
    : valueClass(shareOf(id), FOSSIL_CLASS_WIDTH), [carbon, countryById, shareOf]);
  const classRef = useRef(classOf);
  classRef.current = classOf;

  const showCarbon = carbon && !state.main;
  const metricTitle = showCarbon ? CARBON_TITLE : FOSSIL_TITLE;
  const metricYear = showCarbon ? meta.referenceYear : year;
  function metricValue(id) {
    const value = showCarbon ? countryById.get(id)?.carbonIntensity : shareOf(id);
    if (!Number.isFinite(value)) return null;
    return showCarbon ? `${formatInt(value)} ${CARBON_UNIT}` : `${Math.round(value)}% of electricity`;
  }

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
      setResourceValue(null);
      layerBridge?.current.layer?.onHoverPlant(null);
      layersRef.current?.clearStep();
    },
    onLayerHover(point, x, y) {
      const layer = layerBridge?.current.layer;
      if (!layer) return false;
      layersRef.current.clearStep();
      const plant = layer.placing ? null : layersRef.current.plantAt(point);
      layer.onHoverPlant(plant, x, y);
      setResourceValue(layersRef.current.resourceAt(point));
      return !!plant || layer.placing;
    },
    onLayerClick(point, shiftKey) {
      const layer = layerBridge?.current.layer;
      if (!layer) return false;
      if (layer.placing) {
        const location = layersRef.current.locationAt(point);
        if (location) layer.onPlace(location);
        return true;
      }
      const plant = !shiftKey && layersRef.current.plantAt(point);
      if (plant) layer.onClickPlant(plant);
      return !!plant;
    },
  };

  // Create the renderer once.
  useEffect(() => {
    const tokens = readTokens(Object.values(TOKEN_NAMES));
    const colors = Object.fromEntries(Object.entries(TOKEN_NAMES).map(([key, name]) => [key, tokens[name]]));
    colors.ramp = SEQ_RAMP;
    const layers = createGlobeLayers(() => globeRef.current?.redraw());
    const globe = createGlobe(canvasRef.current, {
      features: globeFeatures,
      focusFeatures: featureById,
      land: globeLand,
      borders,
      classOf: (id) => classRef.current(id),
      colors,
      callbacks: {
        onHover: (...a) => cb.current.onHover(...a),
        onSelect: (...a) => cb.current.onSelect(...a),
        onInteractStart: () => cb.current.onInteractStart(),
        drawLayers: (frame) => layers.draw(frame),
        onLayerHover: (...a) => cb.current.onLayerHover(...a),
        onLayerClick: (...a) => cb.current.onLayerClick(...a),
      },
    });
    globeRef.current = globe;
    layersRef.current = layers;
    if (layerBridge) {
      layerBridge.current.setLayer = layers.setLayer;
      layers.setLayer(layerBridge.current.layer);
    }
    return () => {
      if (layerBridge) layerBridge.current.setLayer = null;
      layers.destroy();
      globe.destroy();
    };
  }, [globeFeatures, globeLand, borders, featureById, layerBridge]);

  useEffect(() => globeRef.current?.resize(width, height), [width, height]);
  useEffect(() => globeRef.current?.setClasses(classOf), [classOf]);
  useEffect(() => setResourceValue(null), [state.main, state.resourceLayer]);

  useEffect(() => {
    globeRef.current?.setHighlight({ main: state.main, hovered: state.hovered, comparison: state.comparison });
  }, [state.main, state.hovered, state.comparison]);

  const focusedCountry = useRef(undefined);
  const ready = !!width && !!height && !hidden;
  useEffect(() => {
    if (!ready || focusedCountry.current === state.main) return;
    const animate = focusedCountry.current !== undefined && !reducedMotion;
    focusedCountry.current = state.main;
    const c = state.main && countryById.get(state.main);
    if (c?.center) globeRef.current?.focusCountry(c.iso3, c.center, { animate });
    else if (!state.main) globeRef.current?.focusCountry(null, [0, 0], { animate: false });
  }, [state.main, countryById, reducedMotion, ready]);

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const g = globeRef.current;
    const layer = layerBridge?.current.layer;
    if (layer && !layer.placing && ['n', 'p'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      const next = layersRef.current.stepPlant(e.key.toLowerCase() === 'n' ? 1 : -1);
      if (next) {
        const rect = canvasRef.current.getBoundingClientRect();
        layer.onHoverPlant(next.plant, rect.left + next.x, rect.top + next.y);
        setTip(null);
        setAnnounce(`${next.plant.name}, ${next.plant.fuel}, ${formatMw(next.plant.mw)}. Press Enter to toggle retirement.`);
      }
      return;
    }
    if (layer && e.key === 'Enter' && !e.shiftKey) {
      const center = [width / 2, height / 2];
      const plant = layer.keyboardPlant;
      if (layer.placing || plant) {
        e.preventDefault();
        if (layer.placing) layer.onPlace(layersRef.current.locationAt(center));
        else layer.onClickPlant(plant);
        return;
      }
    }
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
    layer?.onHoverPlant(null);
    layersRef.current?.clearStep();
    // Keyboard users get the same details as hover, for the country at the centre.
    const id = g.featureAtCenter();
    actions.setHovered(id);
    const [x, y] = g.centerScreenPoint();
    setTip(id ? { id, x, y } : null);
    const value = id && metricValue(id);
    setAnnounce(id
      ? describe(countryById.get(id), `${metricTitle} in ${metricYear}: ${value ?? 'no data'}`)
      : 'Ocean');
  }

  const hovered = tip && countryById.get(tip.id);
  const hoveredValue = hovered && metricValue(hovered.iso3);
  const mainName = state.main ? countryById.get(state.main)?.name : null;

  const label = useMemo(
    () =>
      `Globe of ${globeFeatures.length} countries. ${mainName ? `Advising: ${mainName}. ` : `Shaded by ${metricTitle.toLowerCase()} in ${metricYear}. `}` +
      'Drag to rotate, scroll to zoom, click a country to advise it, shift-click to add it to the comparison. ' +
      'Keyboard: arrow keys rotate, plus and minus zoom, Enter selects the country at the centre, Shift+Enter adds it to the comparison.' +
      (mainName ? ' N and P step through visible power plants. Enter toggles the highlighted plant in the phase-out plan.' : ''),
    [globeFeatures.length, mainName, metricTitle, metricYear],
  );

  return (
    <Wrapper embedded={embedded} hidden={hidden}>
      {!state.main && <header className="panel-header">
        <h2 id="globe-title" className="panel-title">World overview</h2>
        {hasCarbon && (
          <div className="segmented" role="group" aria-label="Globe colouring">
            <button type="button" className={!carbon ? 'is-on' : undefined}
              aria-pressed={!carbon} onClick={() => setCarbon(false)}>Fossil share</button>
            <button type="button" className={carbon ? 'is-on' : undefined}
              aria-pressed={carbon} onClick={() => setCarbon(true)}>{CARBON_TITLE}</button>
          </div>
        )}
      </header>}
      <div className="globe-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={state.placement ? 'globe-canvas is-placing' : 'globe-canvas'}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setTip(null);
            actions.setHovered(null);
            layerBridge?.current.layer?.onHoverPlant(null);
            layersRef.current?.clearStep();
          }}
        />
        {resourceValue && <div className="resource-readout" aria-hidden="true">{resourceValue}</div>}
      </div>

      {!state.main && <div className="globe-legend" role="group" aria-labelledby="globe-legend-title">
        <div className="globe-legend-head">
          <span id="globe-legend-title" className="legend-title">
            {metricTitle} <span className="legend-channel">{showCarbon ? CARBON_UNIT : 'lightness'}</span>
          </span>
          {showCarbon ? <span className="year-value">{metricYear}</span> : <label className="year-control">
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
          </label>}
        </div>
        <ul className="ramp" aria-label="Colour classes">
          {SEQ_RAMP.map((c, i) => (
            <li key={c}>
              <span className="ramp-swatch" style={{ background: c }} aria-hidden="true" />
              {classLabel(i, showCarbon)}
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
      </div>}

      <p className="sr-only" aria-live="polite">{announce}</p>
      {!hidden && hovered && (
        <Tooltip x={tip.x} y={tip.y}>
          <div className="tooltip-title">{hovered.name}</div>
          <TooltipRow label={`${showCarbon ? CARBON_TITLE : 'Fossil share'} ${metricYear}`} muted={hoveredValue == null}>
            {hoveredValue ?? 'no data'}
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
    </Wrapper>
  );
}

function Wrapper({ embedded, hidden, children }) {
  return embedded
    ? <div className="globe-panel is-embedded" hidden={hidden}>{children}</div>
    : <section className="panel globe-panel" aria-labelledby="globe-title" hidden={hidden}>{children}</section>;
}

function describe(c, metric) {
  if (!c) return '';
  const p = c.plants > 0 ? `${formatInt(c.plants)} plants, ${formatMw(c.mw)}` : 'no plants in the database';
  return `${c.name}: ${metric}. ${p}. Enter to advise, Shift+Enter to compare.`;
}
