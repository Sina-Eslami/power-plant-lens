/**
 * Globe renderer: pure D3, no React. Globe.jsx owns its lifecycle.
 *
 * WHAT: an orthographic globe of all countries, shaded by the fossil share of
 * their electricity (T1 overview: where is the grid fossil-dependent?), used to
 * pick the country being advised and the comparison set (T3 locate, T4).
 *
 * DESIGN DECISIONS
 * - Orthographic projection: reads as a physical globe, so it works as a
 *   familiar navigation device. It distorts area at the limb, so it is used
 *   only for overview/selection; plants are shown in the equal-area country
 *   view instead.
 * - Choropleth: fill lightness = class of fossil share (5 classes, single-hue
 *   ramp from tokens.js). Countries without a value are near-white AND hatched:
 *   a second channel, so "no data" is never read as "0% fossil".
 * - Selection is shown by OUTLINES, not fills, because the fill now carries
 *   data: main country = thick solid accent outline; comparison countries =
 *   thinner dashed accent outline; hover = thin ink outline. Each outline gets
 *   a white halo so it separates from any fill class beneath it.
 * - Soft shading (radial gradient over the sphere) adds depth without
 *   encoding anything; it is kept faint so it never reads as a data value.
 * - Rendered on <canvas>: the 50m geometry (~240 shapes) is redrawn on every
 *   drag frame; canvas keeps that smooth where SVG path re-generation stutters.
 *   Hit-testing uses projection.invert + d3.geoContains.
 *
 * INTERACTION
 * - Drag rotates around TWO axes only (team feedback): horizontal drag spins
 *   the globe around its north–south axis (longitude), vertical drag tilts it
 *   (latitude, clamped at the poles). There is never any roll, so north stays
 *   up. (The earlier versor/quaternion drag allowed rotation in every
 *   direction, which tilted the map sideways and disoriented users.)
 * - Wheel / pinch zooms toward the pointer, within limits.
 * - focusCountry() rotates and zooms to a country with d3.geoInterpolate (great-circle path);
 *   duration scales with angular distance; it jumps instead under reduced motion.
 */
import * as d3 from 'd3';

const MIN_ZOOM = 0.85;
const OVERVIEW_MAX_ZOOM = 8;
const FRAME_FRACTION = 0.78;
const MARGIN = 12;

function countryFrame(feature, center, width, height) {
  const project = d3.geoOrthographic().rotate([-center[0], -center[1], 0]).scale(1).translate([0, 0]);
  const path = d3.geoPath(project);
  let geometry = feature.geometry;
  if (geometry.type === 'MultiPolygon') {
    const polygons = geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates }));
    const primary = d3.greatest(polygons, d3.geoArea);
    const [[left, top], [right, bottom]] = path.bounds(primary);
    const gapLimit = Math.min(0.05, Math.max(0.0035, Math.max(right - left, bottom - top) / 8));
    // Keep nearby islands, while leaving overseas territories out of the initial framing.
    const local = polygons.filter((polygon) => {
      if (polygon === primary) return true;
      const [[x0, y0], [x1, y1]] = path.bounds(polygon);
      return Math.hypot(Math.max(left - x1, x0 - right, 0), Math.max(top - y1, y0 - bottom, 0)) <= gapLimit;
    });
    geometry = { type: 'MultiPolygon', coordinates: local.map((polygon) => polygon.coordinates) };
  }
  // Recenter on the midpoint of the projected bounds while keeping north up.
  for (let i = 0; i < 4; i++) {
    const [[left, top], [right, bottom]] = path.bounds(geometry);
    const midpoint = [(left + right) / 2, (top + bottom) / 2];
    if (!midpoint.every(Number.isFinite) || Math.hypot(...midpoint) < 1e-8) break;
    center = project.invert(midpoint);
    project.rotate([-center[0], -center[1], 0]);
  }
  const [[left, top], [right, bottom]] = path.bounds(geometry);
  const span = Math.max(2 * Math.max(-left, right) / width, 2 * Math.max(-top, bottom) / height);
  const scale = FRAME_FRACTION / span;
  return Number.isFinite(scale) && scale > 0 ? { center, scale } : null;
}

export function createGlobe(canvas, { features, focusFeatures, land, borders, classOf, colors, callbacks }) {
  const ctx = canvas.getContext('2d');
  const background = document.createElement('canvas');
  const baseCtx = background.getContext('2d');
  const projection = d3.geoOrthographic().precision(0.3).clipAngle(90);
  const path = d3.geoPath(projection, ctx);
  const basePath = d3.geoPath(projection, baseCtx);
  const sphere = { type: 'Sphere' };
  const graticule = d3.geoGraticule10();

  // Features bucketed by choropleth class (index into colors.ramp; -1 = no data),
  // so a frame needs one fill per class instead of one per country.
  let buckets = [];
  function bucket(fn) {
    buckets = [...colors.ramp.map(() => []), []];
    for (const f of features) {
      const c = fn(f.id);
      buckets[c >= 0 ? c : colors.ramp.length].push(f);
    }
  }
  bucket(classOf);
  const byId = new Map(features.map((f) => [f.id, f]));
  // Bounding boxes pre-filter hit-tests so geoContains runs on 1–3 shapes, not 240.
  const bounds = new Map(features.map((f) => [f.id, d3.geoBounds(f)]));

  let width = 0;
  let height = 0;
  let dpr = 1;
  let baseScale = 1;
  let k = 1; // zoom factor relative to baseScale
  let highlight = { main: null, hovered: null, comparison: [] };
  let dragging = false;
  let hatch = null;
  let baseKey = '';
  let classesVersion = 0;
  let frameId = null;
  let autoFrame = null;
  let focusing = false;

  // ---- drawing -----------------------------------------------------------
  function makeHatch() {
    const size = 6;
    const c = document.createElement('canvas');
    c.width = c.height = size * dpr;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.strokeStyle = colors.hatch;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(0, size);
    g.lineTo(size, 0);
    g.moveTo(-1, 1);
    g.lineTo(1, -1);
    g.moveTo(size - 1, size + 1);
    g.lineTo(size + 1, size - 1);
    g.stroke();
    return ctx.createPattern(c, 'repeat');
  }

  function fill(list, style) {
    baseCtx.beginPath();
    for (const f of list) basePath(f);
    baseCtx.fillStyle = style;
    baseCtx.fill();
  }

  function drawBase() {
    const [cx, cy] = projection.translate();
    const r = projection.scale();
    const main = highlight.main;
    const key = [width, height, dpr, r, ...projection.rotate(), main ?? classesVersion].join(',');
    if (baseKey === key) return;
    baseKey = key;
    baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    baseCtx.clearRect(0, 0, width, height);

    if (main) {
      fill([sphere], colors.ocean);
      fill(land ? [land] : features, colors.landNeutral);
      if (byId.has(main)) fill([byId.get(main)], colors.landFocus);
    } else {
      const ocean = baseCtx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
      ocean.addColorStop(0, colors.ocean);
      ocean.addColorStop(1, colors.oceanShade);
      fill([sphere], ocean);
      baseCtx.beginPath();
      basePath(graticule);
      baseCtx.strokeStyle = colors.graticule;
      baseCtx.lineWidth = 0.5;
      baseCtx.stroke();
      colors.ramp.forEach((color, i) => fill(buckets[i], color));
      const noData = buckets[colors.ramp.length];
      fill(noData, colors.landNoData);
      fill(noData, hatch);
    }

    baseCtx.beginPath();
    basePath(borders);
    baseCtx.strokeStyle = main ? colors.borderNeutral : colors.borderLand;
    baseCtx.lineWidth = 0.6;
    baseCtx.stroke();

    if (!main) {
      const limb = baseCtx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r);
      limb.addColorStop(0, 'rgba(28,30,34,0)');
      limb.addColorStop(1, 'rgba(28,30,34,0.10)');
      fill([sphere], limb);
    }
    baseCtx.beginPath();
    basePath(sphere);
    baseCtx.strokeStyle = colors.ruleStrong;
    baseCtx.lineWidth = 1;
    baseCtx.stroke();
  }

  function draw() {
    drawBase();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(background, 0, 0, width, height);

    const { main, hovered, comparison } = highlight;
    const outline = (f, color, width, dash = []) => {
      ctx.beginPath();
      path(f);
      ctx.setLineDash([]);
      ctx.strokeStyle = colors.halo;
      ctx.lineWidth = width + 2.5;
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (hovered && hovered !== main && byId.has(hovered) && !comparison.includes(hovered)) outline(byId.get(hovered), colors.ink, 1.25);
    // Comparison set: secondary (thinner, dashed) outline.
    for (const id of comparison) if (byId.has(id)) outline(byId.get(id), colors.accent, 1.75, [4, 2.5]);
    // Main country: the strongest mark on the globe.
    if (main && byId.has(main)) outline(byId.get(main), colors.accent, 2.75);
    // Hovering an already-outlined country thickens its outline a little.
    if (hovered && (hovered === main || comparison.includes(hovered)) && byId.has(hovered)) {
      outline(byId.get(hovered), colors.accentStrong, hovered === main ? 3.5 : 2.5, hovered === main ? [] : [4, 2.5]);
    }

    callbacks.drawLayers?.({ ctx, projection, width, height, dpr });
  }

  function scheduleDraw() {
    if (!width || frameId !== null) return;
    frameId = requestAnimationFrame(() => {
      frameId = null;
      draw();
    });
  }

  // ---- hit testing --------------------------------------------------------
  function inBounds([[w, s], [e, n]], [lon, lat]) {
    if (lat < s || lat > n) return false;
    return w <= e ? lon >= w && lon <= e : lon >= w || lon <= e; // crosses antimeridian
  }

  function featureAt([x, y]) {
    const [cx, cy] = projection.translate();
    if (Math.hypot(x - cx, y - cy) > projection.scale()) return null;
    const lonLat = projection.invert([x, y]);
    if (!lonLat || Number.isNaN(lonLat[0])) return null;
    const r = projection.rotate();
    if (d3.geoDistance(lonLat, [-r[0], -r[1]]) > Math.PI / 2) return null; // far side
    for (const f of features) {
      if (inBounds(bounds.get(f.id), lonLat) && d3.geoContains(f, lonLat)) return f.id;
    }
    return null;
  }

  // ---- drag + zoom: two-axis rotation ----------------------------------------
  let start = null; // { pt: [x, y], rotate: [λ, φ, γ] } at the start of a drag
  const midpoint = (t) => (t.length > 1 ? [d3.mean(t, (p) => p[0]), d3.mean(t, (p) => p[1])] : t[0]);
  function anchor(event, el) {
    const t = d3.pointers(event, el);
    start = t.length ? { pt: midpoint(t), n: t.length, rotate: projection.rotate() } : null;
  }

  const zoom = d3
    .zoom()
    .scaleExtent([MIN_ZOOM, OVERVIEW_MAX_ZOOM])
    .clickDistance(4) // a tiny jitter during a click must not count as a drag
    .on('start', function onStart(event) {
      if (!event.sourceEvent) return;
      d3.select(canvas).interrupt('rotate');
      autoFrame = null;
      dragging = true;
      callbacks.onInteractStart?.();
      anchor(event.sourceEvent, this);
    })
    .on('zoom', function onZoom(event) {
      k = event.transform.k;
      projection.scale(baseScale * k);
      const src = event.sourceEvent;
      if (src && start && src.type !== 'wheel') {
        const t = d3.pointers(src, this);
        if (t.length && t.length !== start.n) anchor(src, this); // finger added/removed: re-anchor, no jump
        else if (t.length) {
          const [x, y] = midpoint(t);
          // Degrees per pixel so the globe roughly follows the pointer at any zoom.
          const k = 90 / projection.scale();
          const [l0, p0] = start.rotate;
          projection.rotate([l0 + (x - start.pt[0]) * k, Math.max(-90, Math.min(90, p0 - (y - start.pt[1]) * k)), 0]);
        }
      }
      scheduleDraw();
    })
    .on('end', () => {
      dragging = false;
      start = null;
      canvas.classList.remove('is-dragging');
    });

  const sel = d3.select(canvas).call(zoom).on('dblclick.zoom', null);
  canvas.addEventListener('pointerdown', () => canvas.classList.add('is-dragging'));

  canvas.addEventListener('pointermove', (event) => {
    if (dragging || event.pointerType === 'touch') return;
    const pt = d3.pointer(event, canvas);
    const overPlant = callbacks.onLayerHover?.(pt, event.clientX, event.clientY);
    callbacks.onHover(overPlant ? null : featureAt(pt), event.clientX, event.clientY);
  });
  canvas.addEventListener('pointerleave', () => {
    callbacks.onLayerHover?.(null);
    callbacks.onHover(null);
  });
  canvas.addEventListener('click', (event) => {
    const point = d3.pointer(event, canvas);
    if (callbacks.onLayerClick?.(point, event.shiftKey)) return;
    const id = featureAt(point);
    if (id) callbacks.onSelect(id, { shiftKey: event.shiftKey });
  });

  function applyFocus({ id, center }, animate) {
    const from = projection.rotate();
    const feature = focusFeatures?.get(id) ?? byId.get(id);
    const fit = feature?.geometry && countryFrame(feature, center, width, height);
    const targetCenter = fit?.center ?? center;
    const targetZoom = fit ? Math.max(MIN_ZOOM, fit.scale / baseScale) : id ? 3 : 1;
    zoom.scaleExtent([MIN_ZOOM, Math.max(OVERVIEW_MAX_ZOOM, targetZoom * 4)]);
    sel.interrupt('rotate');
    callbacks.onHover(null);
    if (!animate) {
      projection.rotate([-targetCenter[0], -targetCenter[1], 0]);
      sel.call(zoom.transform, d3.zoomIdentity.scale(targetZoom));
      return;
    }
    const startCenter = [-from[0], -from[1]];
    const centerAt = d3.geoInterpolate(startCenter, targetCenter);
    const zoomAt = d3.interpolateNumber(Math.log(k), Math.log(targetZoom));
    const duration = 450 + (d3.geoDistance(startCenter, targetCenter) / Math.PI) * 950;
    focusing = true;
    sel.transition('rotate').duration(duration).ease(d3.easeCubicInOut)
      .tween('rotate', () => (t) => {
        const [lon, lat] = centerAt(t);
        projection.rotate([-lon, -lat, 0]);
        sel.call(zoom.transform, d3.zoomIdentity.scale(Math.exp(zoomAt(t))));
      })
      .on('end interrupt', () => { focusing = false; });
  }

  // ---- public API -----------------------------------------------------------
  return {
    redraw: scheduleDraw,
    resize(w, h) {
      if (!w || !h || (w === width && h === height)) return;
      width = w;
      height = h;
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      background.width = canvas.width;
      background.height = canvas.height;
      baseKey = '';
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      baseScale = Math.max(1, Math.min(w, h) / 2 - MARGIN);
      projection.translate([w / 2, h / 2]).scale(baseScale * k);
      hatch = makeHatch();
      if (autoFrame) applyFocus(autoFrame, focusing);
      scheduleDraw();
    },
    /** New choropleth classes (e.g. another year): (id) => class index or -1. */
    setClasses(fn) {
      bucket(fn);
      classesVersion++;
      if (!highlight.main) scheduleDraw();
    },
    setHighlight(next) {
      if (next.main === highlight.main && next.hovered === highlight.hovered && next.comparison === highlight.comparison) return;
      highlight = next;
      scheduleDraw();
    },
    /** Frame the selected country on the same movable globe. */
    focusCountry(id, center, { animate = true } = {}) {
      autoFrame = id ? { id, center } : null;
      if (width && height) applyFocus({ id, center }, animate);
    },
    /** Keyboard support: rotate by degrees / zoom by a factor. */
    nudge(dLon, dLat) {
      autoFrame = null;
      sel.interrupt('rotate');
      const [l, p, g] = projection.rotate();
      projection.rotate([l + dLon, Math.max(-90, Math.min(90, p + dLat)), g]);
      scheduleDraw();
    },
    zoomBy(factor) {
      autoFrame = null;
      sel.interrupt('rotate');
      sel.call(zoom.scaleBy, factor);
    },
    /** Country under the centre of the globe (keyboard selection). */
    featureAtCenter() {
      return featureAt(projection.translate());
    },
    centerScreenPoint() {
      const rect = canvas.getBoundingClientRect();
      const [x, y] = projection.translate();
      return [rect.left + x, rect.top + y];
    },
    destroy() {
      if (frameId !== null) cancelAnimationFrame(frameId);
      sel.interrupt('rotate').on('.zoom', null);
    },
  };
}
