/**
 * Plant comparison view (T4 compare plants, T2 shortlist): a scatter plot of the
 * advised country's plants, x = commissioning year, y = capacity (log), colour
 * = fuel group (shared mapping) or capacity factor 2017.
 *
 * WHY A SCATTER PLOT: plant triage (T4) compares two quantitative attributes,
 * age and size, across thousands of plants. Position on a common scale is the
 * most accurate channel for both (Cleveland & McGill), and a scatter plot shows
 * the joint distribution, so clusters ("many old, mid-size gas turbines") and
 * outliers ("one huge young coal plant") are visible at once. See DESIGN_LOG.
 *
 * LOG Y: capacity spans 1 to 22,500 MW (4+ orders of magnitude); on a linear
 * axis all but the largest plants collapse onto the x-axis.
 *
 * UNKNOWN YEAR (50% of plants, Rule 3): plotted in a separate, labelled strip
 * to the right of the x-axis, with deterministic horizontal jitter, as hollow
 * markers (same convention as the map). They are never dropped and never
 * placed at a fake year.
 *
 * LINKING (shared state): the 2D brush writes `brushed`; the map dims every
 * plant outside it. Hover writes/reads `hoveredPlant` (ink ring in both views).
 * Basket plants (selected on the map, or here by click) get the accent ring.
 * The fuel filter (`hiddenFuels`) applies here too.
 *
 * Rendering: points on canvas (the USA has 9,833 plants), axes and brush in SVG.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { usePlants } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { capacityFactor, REFERENCE_YEAR } from '../../data/derive.js';
import { fuelColor } from '../CountryView/encoding.js';
import { formatInt, formatMw, plural } from '../../lib/format.js';
import PlantTooltip from '../PlantTooltip/PlantTooltip.jsx';
import PlantTable from './PlantTable.jsx';
import './PlantScatter.css';

const HEIGHT = 300;
const M = { top: 12, right: 12, bottom: 38, left: 52 };
const STRIP_W = 54; // "year unknown" strip
const STRIP_GAP = 16;
const R = 3; // constant: position carries both values here, size would only add clutter
/** Capacity factor colour: cividis, a sequential scale designed to be readable with colour-vision deficiency. */
const cfColor = d3.scaleSequential(d3.interpolateCividis).domain([0, 1]);

/** Deterministic jitter in [0, 1) from a string id, so points don't jump between renders. */
function jitter(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

export default function PlantScatter() {
  const { state, actions } = useSelection();
  const iso3 = state.main;
  if (!iso3) return null;
  return <ScatterPanel key={iso3} iso3={iso3} state={state} actions={actions} />;
}

function ScatterPanel({ iso3, state, actions }) {
  const { status, plants } = usePlants(iso3);
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const svgRef = useRef(null);
  const brushRef = useRef(null);
  const { width } = useSize(wrapRef);
  const [colorBy, setColorBy] = useState('fuel');
  const [tip, setTip] = useState(null);
  const tokens = useMemo(() => {
    const t = readTokens(['color-plant-stroke', 'color-accent', 'color-ink', 'color-halo', 'color-ink-subtle', 'color-rule-strong', 'color-bg']);
    return { bg: t['color-bg'], stroke: t['color-plant-stroke'], accent: t['color-accent'], ink: t['color-ink'], halo: t['color-halo'], subtle: t['color-ink-subtle'], rule: t['color-rule-strong'] };
  }, []);

  const hidden = useMemo(() => new Set(state.hiddenFuels), [state.hiddenFuels]);
  const basketIds = useMemo(() => new Set(state.basket.map((b) => b.id)), [state.basket]);
  const brushedIds = useMemo(() => (state.brushed ? new Set(state.brushed) : null), [state.brushed]);

  // Scales and screen positions, recomputed only when data or size change.
  const layout = useMemo(() => {
    if (!width || !plants.length) return null;
    const known = plants.filter((p) => p.year != null);
    const plotRight = width - M.right - STRIP_W - STRIP_GAP;
    const [y0, y1] = d3.extent(known, (p) => p.year);
    const x = d3.scaleLinear().domain(known.length ? [Math.floor((y0 - 1) / 10) * 10, Math.max(y1 + 1, REFERENCE_YEAR + 1)] : [1950, 2020]).range([M.left, plotRight]);
    const mwExtent = d3.extent(plants, (p) => Math.max(0.1, p.mw));
    const y = d3.scaleLog().domain([Math.min(1, mwExtent[0]), Math.max(10, mwExtent[1])]).nice().range([HEIGHT - M.bottom, M.top]);
    const stripX0 = plotRight + STRIP_GAP;
    const sx = new Float32Array(plants.length);
    const sy = new Float32Array(plants.length);
    plants.forEach((p, i) => {
      sx[i] = p.year != null ? x(p.year) : stripX0 + 6 + jitter(p.id) * (STRIP_W - 12);
      sy[i] = y(Math.max(0.1, p.mw));
    });
    return { x, y, sx, sy, plotRight, stripX0, unknown: plants.length - known.length };
  }, [plants, width]);

  // ---- canvas points --------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${HEIGHT}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    const { sx, sy } = layout;
    // Unknown-year strip background, drawn on the canvas UNDER the points (the SVG layer sits on top).
    ctx.fillStyle = tokens.bg;
    ctx.fillRect(layout.stripX0, M.top, STRIP_W, HEIGHT - M.top - M.bottom);
    const idx = new Map(plants.map((p, i) => [p.id, i]));

    const mark = (i, dim) => {
      const p = plants[i];
      const x = sx[i];
      const y = sy[i];
      let fill;
      let square = false;
      if (colorBy === 'cf') {
        const cf = capacityFactor(p);
        if (!cf) fill = null; // no generation data: grey outline only
        else if (cf.outOfRange) fill = 'warn';
        else {
          fill = cfColor(cf.value);
          square = cf.source === 'estimated';
        }
      } else fill = fuelColor(p.group);
      ctx.globalAlpha = dim ? 0.12 : 0.85;
      ctx.beginPath();
      if (fill === 'warn') {
        // Impossible capacity factor: an × in ink, never a colour from the scale.
        ctx.moveTo(x - R, y - R); ctx.lineTo(x + R, y + R); ctx.moveTo(x + R, y - R); ctx.lineTo(x - R, y + R);
        ctx.lineWidth = 1.4; ctx.strokeStyle = tokens.ink; ctx.stroke();
        return;
      }
      if (square) ctx.rect(x - R, y - R, 2 * R, 2 * R);
      else ctx.arc(x, y, R, 0, 2 * Math.PI);
      if (fill === null) {
        ctx.lineWidth = 1; ctx.strokeStyle = tokens.subtle; ctx.stroke();
      } else if (p.year == null && colorBy === 'fuel') {
        ctx.lineWidth = 1.4; ctx.strokeStyle = fill; ctx.stroke(); // hollow = unknown year (as on the map)
      } else {
        ctx.fillStyle = fill; ctx.fill();
        if (!dim) { ctx.globalAlpha = 1; ctx.lineWidth = 0.5; ctx.strokeStyle = tokens.stroke; ctx.stroke(); }
      }
    };
    const visible = (i) => !hidden.has(plants[i].group);
    // Draw order: large plants first so small ones stay visible; dimmed (outside brush) under the rest.
    if (brushedIds) {
      for (let i = 0; i < plants.length; i++) if (visible(i) && !brushedIds.has(plants[i].id)) mark(i, true);
      for (let i = 0; i < plants.length; i++) if (visible(i) && brushedIds.has(plants[i].id)) mark(i, false);
    } else {
      for (let i = 0; i < plants.length; i++) if (visible(i)) mark(i, false);
    }
    ctx.globalAlpha = 1;
    const ring = (i, color, w, r) => {
      if (i == null || !visible(i)) return;
      ctx.beginPath();
      ctx.arc(sx[i], sy[i], r, 0, 2 * Math.PI);
      ctx.lineWidth = w + 2.5; ctx.strokeStyle = tokens.halo; ctx.stroke();
      ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
    };
    for (const id of basketIds) ring(idx.get(id), tokens.accent, 2, R + 3);
    if (state.hoveredPlant) ring(idx.get(state.hoveredPlant), tokens.ink, 1.5, basketIds.has(state.hoveredPlant) ? R + 6 : R + 3);
  }, [layout, plants, width, colorBy, hidden, brushedIds, basketIds, state.hoveredPlant, tokens]);

  // ---- axes + brush (SVG) ---------------------------------------------------
  const brushedRef = useRef(state.brushed);
  brushedRef.current = state.brushed;
  useEffect(() => {
    if (!layout) return;
    const { x, y, plotRight, stripX0, sx, sy } = layout;
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', HEIGHT);
    svg.selectAll('*').remove();
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${HEIGHT - M.bottom})`)
      .call(d3.axisBottom(x).ticks(Math.max(3, Math.floor((plotRight - M.left) / 70))).tickFormat(d3.format('d')).tickSizeOuter(0));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${M.left},0)`)
      .call(d3.axisLeft(y).tickValues(y.ticks().filter((t) => Math.log10(t) % 1 === 0)).tickFormat(d3.format(',')).tickSize(-(plotRight - M.left)));
    svg.append('text').attr('class', 'ax-title').attr('x', (M.left + plotRight) / 2).attr('y', HEIGHT - 4).attr('text-anchor', 'middle')
      .text('Commissioning year');
    svg.append('text').attr('class', 'ax-title').attr('transform', `translate(12,${(M.top + HEIGHT - M.bottom) / 2}) rotate(-90)`)
      .attr('text-anchor', 'middle').text('Capacity (MW, log scale)');
    // Reference year: ages in the tooltip are measured to this line.
    svg.append('line').attr('class', 'ref-line').attr('x1', x(REFERENCE_YEAR)).attr('x2', x(REFERENCE_YEAR)).attr('y1', M.top).attr('y2', HEIGHT - M.bottom);
    svg.append('text').attr('class', 'ax-title').attr('x', x(REFERENCE_YEAR) - 3).attr('y', M.top + 8).attr('text-anchor', 'end').text(REFERENCE_YEAR);
    // Unknown-year strip: separated by a gap and its own background so it is not read as a year.
    svg.append('text').attr('class', 'ax-title').attr('x', stripX0 + STRIP_W / 2).attr('y', HEIGHT - M.bottom + 14).attr('text-anchor', 'middle').text('Year');
    svg.append('text').attr('class', 'ax-title').attr('x', stripX0 + STRIP_W / 2).attr('y', HEIGHT - M.bottom + 26).attr('text-anchor', 'middle').text('unknown');

    // 2D brush over the plot AND the strip (selects by capacity in the strip).
    const inside = ([[x0, y0], [x1, y1]]) => {
      const ids = [];
      for (let i = 0; i < plants.length; i++) {
        if (hiddenRef.current.has(plants[i].group)) continue;
        if (sx[i] >= x0 && sx[i] <= x1 && sy[i] >= y0 && sy[i] <= y1) ids.push(plants[i].id);
      }
      return ids;
    };
    let frame = 0;
    const brush = d3.brush()
      .extent([[M.left, M.top], [stripX0 + STRIP_W, HEIGHT - M.bottom]])
      .on('brush end', (event) => {
        if (!event.sourceEvent) return; // programmatic clear
        cancelAnimationFrame(frame);
        const sel = event.selection;
        if (!sel) {
          if (event.type === 'end') {
            // A click without dragging: toggle the plant under the pointer (if any), else clear the brush.
            const [mx, my] = d3.pointer(event.sourceEvent, svgRef.current);
            const hit = hitTest(mx, my);
            if (hit != null) actions.toggleBasket(plants[hit].id, iso3);
            actions.setBrushed(null);
          }
          return;
        }
        frame = requestAnimationFrame(() => actions.setBrushed(inside(sel)));
      });
    const g = svg.append('g').attr('class', 'brush').call(brush);
    brushRef.current = { brush, g };
    g.select('.overlay').attr('aria-hidden', 'true');
    // Hover: the brush overlay receives the pointer, so hit-test from it.
    g.on('pointermove.hover', (event) => {
      if (event.buttons) return;
      const [mx, my] = d3.pointer(event, svgRef.current);
      const hit = hitTest(mx, my);
      actions.setHoveredPlant(hit == null ? null : plants[hit].id);
      setTip(hit == null ? null : { plant: plants[hit], x: event.clientX, y: event.clientY });
    });
    g.on('pointerleave.hover', () => {
      actions.setHoveredPlant(null);
      setTip(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [layout, width, plants, iso3, actions]); // eslint-disable-line react-hooks/exhaustive-deps

  // Brush cleared elsewhere (e.g. "Clear" button) → remove the brush rectangle.
  useEffect(() => {
    if (!state.brushed && brushRef.current) brushRef.current.g.call(brushRef.current.brush.move, null);
  }, [state.brushed]);

  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const quadtree = useMemo(
    () => (layout ? d3.quadtree().x((i) => layout.sx[i]).y((i) => layout.sy[i]).addAll(plants.map((_, i) => i)) : null),
    [layout, plants],
  );
  function hitTest(mx, my) {
    if (!quadtree) return null;
    // Nearest visible plant within 6 px.
    let best = null;
    let bestD = 6;
    quadtree.visit((node, x0, y0, x1, y1) => {
      if (!node.length) {
        let n = node;
        do {
          const i = n.data;
          const d = Math.hypot(layout.sx[i] - mx, layout.sy[i] - my);
          if (!hiddenRef.current.has(plants[i].group) && d < bestD) [best, bestD] = [i, d];
        } while ((n = n.next));
      }
      return x0 > mx + bestD || x1 < mx - bestD || y0 > my + bestD || y1 < my - bestD;
    });
    return best;
  }

  const brushedPlants = useMemo(
    () => (brushedIds ? plants.filter((p) => brushedIds.has(p.id) && !hidden.has(p.group)) : null),
    [plants, brushedIds, hidden],
  );
  const visibleCount = useMemo(() => plants.filter((p) => !hidden.has(p.group)).length, [plants, hidden]);

  return (
    <section className="panel scatter-panel" aria-labelledby="scatter-title">
      <header className="panel-header">
        <div>
          <h2 id="scatter-title" className="panel-title">Plant comparison</h2>
          <p className="panel-hint">Drag to brush plants (linked to the map) · click a plant to add it to the basket</p>
        </div>
        <div className="segmented" role="group" aria-label="Colour points by">
          <button type="button" aria-pressed={colorBy === 'fuel'} className={colorBy === 'fuel' ? 'is-on' : ''} onClick={() => setColorBy('fuel')}>Fuel</button>
          <button type="button" aria-pressed={colorBy === 'cf'} className={colorBy === 'cf' ? 'is-on' : ''} onClick={() => setColorBy('cf')}>Capacity factor {REFERENCE_YEAR}</button>
        </div>
      </header>

      {/* Always mounted: useSize must observe it from the first render. */}
      <div className="scatter-wrap" ref={wrapRef} style={{ height: plants.length ? HEIGHT : 0 }}>
        <canvas ref={canvasRef} aria-hidden="true" />
        <svg ref={svgRef} role="img" aria-label={`Scatter plot of ${plural(visibleCount, 'plant')}: commissioning year against capacity on a log scale. ${layout ? `${formatInt(layout.unknown)} plants with unknown year are in a separate strip on the right.` : ''} The table below lists the same plants and is keyboard accessible.`} />
      </div>
      {status === 'loading' && <div className="scatter-placeholder">Loading plants…</div>}
      {status === 'ready' && plants.length === 0 && <div className="scatter-placeholder">No plants in the database for this country.</div>}
      {plants.length > 0 && (
        <>
          {colorBy === 'cf' ? <CfLegend /> : (
            <p className="legend-note">Colour = fuel (legend in the country view) · hollow = commissioning year unknown · same filter as the map.</p>
          )}
          <div className="brush-bar" aria-live="polite">
            {brushedPlants ? (
              <>
                <span>
                  Brushed: <strong>{plural(brushedPlants.length, 'plant')}</strong> · {formatMw(d3.sum(brushedPlants, (p) => p.mw))}
                </span>
                <button type="button" className="link-button" disabled={!brushedPlants.length}
                  onClick={() => actions.addManyToBasket(brushedPlants.map((p) => p.id), iso3)}>
                  add all to basket
                </button>
                <button type="button" className="link-button" onClick={() => actions.setBrushed(null)}>clear brush</button>
              </>
            ) : (
              <span className="muted">No brush: the table shows the largest plants. Drag in the plot to select a group.</span>
            )}
          </div>
          <PlantTable
            plants={brushedPlants ?? plants.filter((p) => !hidden.has(p.group))}
            iso3={iso3}
            basketIds={basketIds}
            hoveredId={state.hoveredPlant}
            actions={actions}
            onTip={setTip}
          />
        </>
      )}
      {tip && <PlantTooltip plant={tip.plant} x={tip.x} y={tip.y} inBasket={basketIds.has(tip.plant.id)} />}
    </section>
  );
}

function CfLegend() {
  const stops = d3.range(0, 1.01, 0.1).map((t) => cfColor(t)).join(',');
  return (
    <div className="cf-legend">
      <span className="cf-ramp-wrap">
        <span className="cf-ramp" style={{ background: `linear-gradient(to right, ${stops})` }} aria-hidden="true" />
        <span className="cf-ticks"><span>0%</span><span>50%</span><span>100%</span></span>
      </span>
      <span><span className="cf-shape is-circle" aria-hidden="true" /> reported</span>
      <span><span className="cf-shape is-square" aria-hidden="true" /> estimated</span>
      <span><span aria-hidden="true">×</span> outside 0–100% (data error)</span>
      <span><span className="cf-shape is-none" aria-hidden="true" /> no generation data</span>
    </div>
  );
}

