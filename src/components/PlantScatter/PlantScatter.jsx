/**
 * Plant explorer (T4 compare plants, T2 shortlist): a CONFIGURABLE scatter plot
 * of the advised country's plants. The user picks x, y, size and colour from:
 * commissioning year, age, capacity, capacity factor 2017, site solar yield,
 * site wind CF and fuel (see attributes.js). Default: x = year, y = capacity
 * (log), colour = fuel, no size: the age × size view of the original plot.
 *
 * WHY A CONFIGURABLE SCATTER PLOT (and not a SPLOM or parallel coordinates):
 * plant triage compares two attributes at a time with the most accurate
 * channel (position on a common scale, Cleveland & McGill), and the question
 * changes ("old AND large?", "fossil plant on a sunny site?"). One large,
 * re-mappable scatter plot keeps that accuracy at a readable size inside one
 * screen; a 6×6 scatter-plot matrix would make each cell tiny, and parallel
 * coordinates lose the 2D pattern and overplot badly with 10,000 lines.
 *
 * MISSING VALUES (Rule 3): a plant without a value on the x-attribute goes in a
 * labelled strip right of the plot, without a y-value in a strip above it
 * (deterministic jitter); missing colour = grey ring. Never dropped, never 0.
 * CAPACITY FACTOR: estimated values are squares, impossible values (< 0 or > 1)
 * are × marks at the axis edge.
 *
 * LINKING (shared state): 2D brush → `brushed` (the map dims the rest); hover
 * ↔ `hoveredPlant`; basket rings; the fuel filter applies here too.
 * Rendering: points on canvas (9,833 in the USA), axes and brush in SVG.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { usePlants } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { REFERENCE_YEAR } from '../../data/derive.js';
import { fuelColor } from '../CountryView/encoding.js';
import { formatInt, formatMw, plural } from '../../lib/format.js';
import PlantTooltip from '../PlantTooltip/PlantTooltip.jsx';
import PlantTable from './PlantTable.jsx';
import { FUEL_GROUPS } from '../../data/fuel.js';
import { ATTRS, AXIS_OPTIONS, COLOR_OPTIONS, SIZE_OPTIONS, axisFor, isEstimated, isFlagged, positionScale } from './attributes.js';
import './PlantScatter.css';

const M = { top: 10, right: 10, bottom: 38, left: 54 };
const STRIP = 44; // width/height of an "unknown" strip
const GAP = 12;
const R = 3; // default point radius when size encodes nothing

/** Deterministic jitter in [0, 1) from a string, so points don't jump between renders. */
function jitter(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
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
  const { width, height: HEIGHT } = useSize(wrapRef); // fills the space the tab gives it (no page scroll)
  const [enc, setEnc] = useState({ x: 'year', y: 'mw', size: 'none', color: 'fuel' });
  const [tip, setTip] = useState(null);
  const tokens = useMemo(() => {
    const t = readTokens(['color-plant-stroke', 'color-accent', 'color-ink', 'color-halo', 'color-ink-subtle', 'color-bg']);
    return { bg: t['color-bg'], stroke: t['color-plant-stroke'], accent: t['color-accent'], ink: t['color-ink'], halo: t['color-halo'], subtle: t['color-ink-subtle'] };
  }, []);

  const hidden = useMemo(() => new Set(state.hiddenFuels), [state.hiddenFuels]);
  const basketIds = useMemo(() => new Set(state.basket.map((b) => b.id)), [state.basket]);
  const brushedIds = useMemo(() => (state.brushed ? new Set(state.brushed) : null), [state.brushed]);
  const usesCf = [enc.x, enc.y, enc.size, enc.color].includes('cf');

  // Colour and size encodings (shared by canvas and legend).
  const colorEnc = useMemo(() => {
    if (enc.color === 'fuel') return { kind: 'fuel', of: (p) => fuelColor(p.group) };
    const a = ATTRS[enc.color];
    const vals = plants.map(a.get).filter((v) => v != null);
    const domain = a.domain ?? (vals.length ? d3.extent(vals) : [0, 1]);
    // Cividis: sequential, perceptually ordered, readable with colour-vision deficiency, and not a fuel hue set.
    const s = d3.scaleSequential(d3.interpolateCividis).domain(domain).clamp(true);
    return { kind: 'seq', attr: a, scale: s, domain, of: (p) => (a.get(p) == null ? null : s(a.get(p))) };
  }, [enc.color, plants]);
  const sizeEnc = useMemo(() => {
    if (enc.size === 'none') return { kind: 'none', of: () => R };
    const a = ATTRS[enc.size];
    const vals = plants.map(a.get).filter((v) => v != null);
    const domain = a.domain ?? (vals.length ? [Math.min(0, d3.min(vals)), d3.max(vals)] : [0, 1]);
    const s = d3.scaleSqrt().domain(domain).range([1.5, 9]).clamp(true); // area ∝ value
    return { kind: 'size', attr: a, scale: s, domain, of: (p) => (a.get(p) == null ? 1.5 : s(a.get(p))) };
  }, [enc.size, plants]);

  // Positions: recomputed when data, size or the x/y choice change.
  const layout = useMemo(() => {
    if (!width || !HEIGHT || !plants.length) return null;
    const ax = ATTRS[enc.x];
    const ay = ATTRS[enc.y];
    const xUnknown = plants.filter((p) => ax.get(p) == null).length;
    const yUnknown = plants.filter((p) => ay.get(p) == null).length;
    const left = M.left + (ay.type === 'c' ? 54 : 0) + (yUnknown ? 22 : 0); // room for the strip label
    const plotRight = width - M.right - (xUnknown ? STRIP + GAP : 0);
    const plotTop = M.top + (yUnknown ? STRIP + GAP : 0);
    const plotBottom = HEIGHT - M.bottom;
    if (plotRight - left < 60 || plotBottom - plotTop < 60) return null;
    const xs = positionScale(enc.x, plants, [left, plotRight]);
    const ys = positionScale(enc.y, plants, [plotBottom, plotTop]);
    const stripX0 = plotRight + GAP;
    const sx = new Float32Array(plants.length);
    const sy = new Float32Array(plants.length);
    plants.forEach((p, i) => {
      const xv = ax.get(p);
      const yv = ay.get(p);
      sx[i] = xv != null ? xs.pos(xv, jitter(p.id)) : stripX0 + 5 + jitter(p.id) * (STRIP - 10);
      sy[i] = yv != null ? ys.pos(yv, jitter(`${p.id}y`)) : M.top + 5 + jitter(`${p.id}y`) * (STRIP - 10);
    });
    return { xs, ys, sx, sy, left, plotRight, plotTop, plotBottom, stripX0, xUnknown, yUnknown };
  }, [plants, width, HEIGHT, enc.x, enc.y]);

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
    // "Unknown" strips: tinted background under the points (the SVG layer sits on top).
    ctx.fillStyle = tokens.bg;
    if (layout.xUnknown) ctx.fillRect(layout.stripX0, layout.plotTop, STRIP, layout.plotBottom - layout.plotTop);
    if (layout.yUnknown) ctx.fillRect(layout.left, M.top, layout.plotRight - layout.left, STRIP);
    const idx = new Map(plants.map((p, i) => [p.id, i]));

    const mark = (i, dim) => {
      const p = plants[i];
      const x = sx[i];
      const y = sy[i];
      const r = sizeEnc.of(p);
      ctx.globalAlpha = dim ? 0.12 : 0.85;
      ctx.beginPath();
      if (usesCf && isFlagged(p)) {
        // Impossible capacity factor: an × in ink, never a colour from the scale.
        const k = Math.max(r, 3);
        ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k);
        ctx.lineWidth = 1.4; ctx.strokeStyle = tokens.ink; ctx.stroke();
        return;
      }
      if (usesCf && isEstimated(p)) ctx.rect(x - r, y - r, 2 * r, 2 * r); // estimated CF = square
      else ctx.arc(x, y, r, 0, 2 * Math.PI);
      const fill = colorEnc.of(p);
      if (fill == null) {
        ctx.lineWidth = 1; ctx.strokeStyle = tokens.subtle; ctx.stroke(); // unknown colour value
      } else if (p.year == null && colorEnc.kind === 'fuel') {
        ctx.lineWidth = 1.4; ctx.strokeStyle = fill; ctx.stroke(); // hollow = unknown year (as on the map)
      } else {
        ctx.fillStyle = fill; ctx.fill();
        if (!dim) { ctx.globalAlpha = 1; ctx.lineWidth = 0.5; ctx.strokeStyle = tokens.stroke; ctx.stroke(); }
      }
    };
    const visible = (i) => !hidden.has(plants[i].group);
    // Large first, so small points stay on top (plants arrive sorted by MW; re-sort when size encodes something else).
    const order = sizeEnc.kind === 'none' ? d3.range(plants.length) : d3.range(plants.length).sort((a, b) => sizeEnc.of(plants[b]) - sizeEnc.of(plants[a]));
    if (brushedIds) {
      for (const i of order) if (visible(i) && !brushedIds.has(plants[i].id)) mark(i, true);
      for (const i of order) if (visible(i) && brushedIds.has(plants[i].id)) mark(i, false);
    } else {
      for (const i of order) if (visible(i)) mark(i, false);
    }
    ctx.globalAlpha = 1;
    const ring = (i, color, w, gap) => {
      if (i == null || !visible(i)) return;
      ctx.beginPath();
      ctx.arc(sx[i], sy[i], sizeEnc.of(plants[i]) + gap, 0, 2 * Math.PI);
      ctx.lineWidth = w + 2.5; ctx.strokeStyle = tokens.halo; ctx.stroke();
      ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
    };
    for (const id of basketIds) ring(idx.get(id), tokens.accent, 2, 3);
    if (state.hoveredPlant) ring(idx.get(state.hoveredPlant), tokens.ink, 1.5, basketIds.has(state.hoveredPlant) ? 6 : 3);
  }, [layout, plants, width, HEIGHT, colorEnc, sizeEnc, usesCf, hidden, brushedIds, basketIds, state.hoveredPlant, tokens]);

  // ---- axes + brush (SVG) ---------------------------------------------------
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  useEffect(() => {
    const svg = d3.select(svgRef.current).attr('width', width).attr('height', HEIGHT);
    svg.selectAll('*').remove();
    if (!layout) return undefined;
    const { xs, ys, left, plotRight, plotTop, plotBottom, stripX0, sx, sy } = layout;
    const ax = ATTRS[enc.x];
    const ay = ATTRS[enc.y];
    const gx = svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${plotBottom})`).call(axisFor(enc.x, xs, 'bottom', plotRight - left));
    if (ax.type === 'q') gx.selectAll('.tick line').attr('y2', -(plotBottom - plotTop)).attr('class', 'grid');
    const gy = svg.append('g').attr('class', 'axis').attr('transform', `translate(${left},0)`).call(axisFor(enc.y, ys, 'left', plotBottom - plotTop));
    if (ay.type === 'q') gy.selectAll('.tick line').attr('x2', plotRight - left).attr('class', 'grid');
    svg.append('text').attr('class', 'ax-title').attr('x', (left + plotRight) / 2).attr('y', HEIGHT - 4).attr('text-anchor', 'middle').text(ax.label);
    svg.append('text').attr('class', 'ax-title').attr('transform', `translate(11,${(plotTop + plotBottom) / 2}) rotate(-90)`).attr('text-anchor', 'middle').text(ay.label);
    if (enc.x === 'year') {
      svg.append('line').attr('class', 'ref-line').attr('x1', xs.pos(REFERENCE_YEAR)).attr('x2', xs.pos(REFERENCE_YEAR)).attr('y1', plotTop).attr('y2', plotBottom);
      svg.append('text').attr('class', 'ax-title').attr('x', xs.pos(REFERENCE_YEAR) - 3).attr('y', plotTop + 9).attr('text-anchor', 'end').text(REFERENCE_YEAR);
    }
    if (layout.xUnknown) {
      svg.append('text').attr('class', 'ax-title').attr('x', stripX0 + STRIP / 2).attr('y', plotBottom + 13).attr('text-anchor', 'middle').text(`${ax.short}`);
      svg.append('text').attr('class', 'ax-title').attr('x', stripX0 + STRIP / 2).attr('y', plotBottom + 24).attr('text-anchor', 'middle').text(`unknown (${formatInt(layout.xUnknown)})`);
    }
    if (layout.yUnknown) {
      svg.append('text').attr('class', 'ax-title').attr('x', left - 4).attr('y', M.top + STRIP / 2 - 5).attr('text-anchor', 'end').text(`${ay.short}`);
      svg.append('text').attr('class', 'ax-title').attr('x', left - 4).attr('y', M.top + STRIP / 2 + 6).attr('text-anchor', 'end').text(`unknown (${formatInt(layout.yUnknown)})`);
    }

    // 2D brush over the plot AND both strips.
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
      .extent([[left, M.top], [layout.xUnknown ? stripX0 + STRIP : plotRight, plotBottom]])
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
  }, [layout, width, HEIGHT, plants, iso3, actions, enc.x, enc.y]); // eslint-disable-line react-hooks/exhaustive-deps

  // Brush cleared elsewhere (e.g. "clear brush") → remove the rectangle.
  useEffect(() => {
    if (!state.brushed && brushRef.current) brushRef.current.g.call(brushRef.current.brush.move, null);
  }, [state.brushed]);

  const quadtree = useMemo(
    () => (layout ? d3.quadtree().x((i) => layout.sx[i]).y((i) => layout.sy[i]).addAll(plants.map((_, i) => i)) : null),
    [layout, plants],
  );
  function hitTest(mx, my) {
    if (!quadtree) return null;
    let best = null;
    let bestD = 12;
    quadtree.visit((node, x0, y0, x1, y1) => {
      if (!node.length) {
        let n = node;
        do {
          const i = n.data;
          const d = Math.hypot(layout.sx[i] - mx, layout.sy[i] - my) - sizeEnc.of(plants[i]);
          if (!hiddenRef.current.has(plants[i].group) && d < Math.min(bestD, 4)) [best, bestD] = [i, d];
        } while ((n = n.next));
      }
      return x0 > mx + 12 || x1 < mx - 12 || y0 > my + 12 || y1 < my - 12;
    });
    return best;
  }

  const brushedPlants = useMemo(
    () => (brushedIds ? plants.filter((p) => brushedIds.has(p.id) && !hidden.has(p.group)) : null),
    [plants, brushedIds, hidden],
  );
  const visibleCount = useMemo(() => plants.filter((p) => !hidden.has(p.group)).length, [plants, hidden]);
  const setKey = (k) => (e) => setEnc((s) => ({ ...s, [k]: e.target.value }));
  const optLabel = (k) => (k === 'none' ? 'Nothing' : ATTRS[k].short);

  return (
    <div className="tab-view scatter-view">
      <header className="encoding-controls" role="group" aria-label="Choose what the plot shows">
        {[['x', 'x-axis', AXIS_OPTIONS], ['y', 'y-axis', AXIS_OPTIONS], ['size', 'Size', SIZE_OPTIONS], ['color', 'Colour', COLOR_OPTIONS]].map(([k, label, opts]) => (
          <label key={k} className="enc-select">
            <span>{label}</span>
            <select value={enc[k]} onChange={setKey(k)}>
              {opts.map((o) => <option key={o} value={o}>{optLabel(o)}</option>)}
            </select>
          </label>
        ))}
        <button type="button" className="link-button" onClick={() => setEnc({ x: 'year', y: 'mw', size: 'none', color: 'fuel' })}>default</button>
      </header>

      {/* Always mounted: useSize must observe it from the first render. */}
      <div className="scatter-wrap" ref={wrapRef} hidden={!plants.length}>
        <canvas ref={canvasRef} aria-hidden="true" />
        <svg ref={svgRef} role="img"
          aria-label={`Scatter plot of ${plural(visibleCount, 'plant')}: ${ATTRS[enc.x].label} against ${ATTRS[enc.y].label}${enc.color !== 'fuel' ? `, coloured by ${ATTRS[enc.color].label}` : ''}${enc.size !== 'none' ? `, sized by ${ATTRS[enc.size].label}` : ''}. Plants with unknown values are in labelled strips. The table below lists the same plants.`} />
      </div>
      {status === 'loading' && <div className="scatter-placeholder">Loading plants…</div>}
      {status === 'ready' && plants.length === 0 && <div className="scatter-placeholder">No plants in the database for this country.</div>}
      {plants.length > 0 && (
        <>
          <EncodingLegend colorEnc={colorEnc} sizeEnc={sizeEnc} usesCf={usesCf} />
          <div className="brush-bar" aria-live="polite">
            <label className="enc-select fuel-select">
              <span className="sr-only">Select all plants of one fuel</span>
              <select
                value=""
                onChange={(e) => {
                  const k = e.target.value;
                  if (!k) return;
                  const kinds = { fossil: (g) => g.kind === 'fossil', renewable: (g) => g.kind === 'renewable' };
                  const keys = kinds[k] ? FUEL_GROUPS.filter(kinds[k]).map((g) => g.key) : [k];
                  // A "brush by fuel": same shared selection as a drawn brush (map, table, basket button).
                  actions.setBrushed(plants.filter((p) => keys.includes(p.group) && !hidden.has(p.group)).map((p) => p.id));
                }}
              >
                <option value="">Select all of a fuel…</option>
                <option value="fossil">All fossil</option>
                <option value="renewable">All renewables</option>
                {FUEL_GROUPS.filter((g) => plants.some((p) => p.group === g.key)).map((g) => (
                  <option key={g.key} value={g.key}>{g.label} ({plants.filter((p) => p.group === g.key).length})</option>
                ))}
              </select>
            </label>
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
              <span className="muted">or drag in the plot to brush a group (the map shows it); click a point to add it to the basket.</span>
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
    </div>
  );
}

function EncodingLegend({ colorEnc, sizeEnc, usesCf }) {
  return (
    <div className="enc-legend">
      {colorEnc.kind === 'fuel' ? (
        <span>Colour = fuel (legend beside the map) · hollow = commissioning year unknown</span>
      ) : (
        <span className="enc-ramp">
          <span>Colour = {colorEnc.attr.short}</span>
          <span className="cf-ramp-wrap">
            <span className="cf-ramp" style={{ background: `linear-gradient(to right, ${d3.range(0, 1.01, 0.1).map((t) => colorEnc.scale(colorEnc.domain[0] + t * (colorEnc.domain[1] - colorEnc.domain[0]))).join(',')})` }} aria-hidden="true" />
            <span className="cf-ticks"><span>{colorEnc.attr.fmt(colorEnc.domain[0])}</span><span>{colorEnc.attr.fmt(colorEnc.domain[1])}</span></span>
          </span>
          <span><span className="cf-shape is-none" aria-hidden="true" /> unknown</span>
        </span>
      )}
      {sizeEnc.kind === 'size' && (
        <span>Size (area) = {sizeEnc.attr.short}, {sizeEnc.attr.fmt(sizeEnc.domain[0])}–{sizeEnc.attr.fmt(sizeEnc.domain[1])}</span>
      )}
      {usesCf && (
        <span>
          <span className="cf-shape is-circle" aria-hidden="true" /> reported <span className="cf-shape is-square" aria-hidden="true" /> estimated{' '}
          <span aria-hidden="true">×</span> outside 0–100% (data error)
        </span>
      )}
    </div>
  );
}
