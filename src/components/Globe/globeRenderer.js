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
 * - Drag rotates with versor (quaternion) maths: the point under the pointer
 *   stays under the pointer, with no gimbal lock near the poles.
 *   (Technique: Jason Davies / Mike Bostock, "Versor Dragging".)
 * - Wheel / pinch zooms toward the pointer, within limits.
 * - rotateTo() animates to a country with d3.geoInterpolate (great-circle path);
 *   duration scales with angular distance; it jumps instead under reduced motion.
 */
import * as d3 from 'd3';
import versor from 'versor';

const SCALE_EXTENT = [0.85, 8]; // relative to "globe fits the panel"
const MARGIN = 12;

export function createGlobe(canvas, { features, borders, classOf, colors, callbacks }) {
  const ctx = canvas.getContext('2d');
  const projection = d3.geoOrthographic().precision(0.3).clipAngle(90);
  const path = d3.geoPath(projection, ctx);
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
    ctx.beginPath();
    for (const f of list) path(f);
    ctx.fillStyle = style;
    ctx.fill();
  }

  function draw() {
    const [cx, cy] = projection.translate();
    const r = projection.scale();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Ocean with a soft light from the upper left.
    const ocean = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    ocean.addColorStop(0, colors.ocean);
    ocean.addColorStop(1, colors.oceanShade);
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = ocean;
    ctx.fill();

    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = colors.graticule;
    ctx.lineWidth = 0.5;
    ctx.stroke();

    colors.ramp.forEach((color, i) => fill(buckets[i], color));
    const noData = buckets[colors.ramp.length];
    fill(noData, colors.landNoData);
    fill(noData, hatch);

    ctx.beginPath();
    path(borders);
    ctx.strokeStyle = colors.borderLand;
    ctx.lineWidth = 0.6;
    ctx.stroke();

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

    // Limb darkening: a faint vignette toward the edge of the sphere.
    const limb = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r);
    limb.addColorStop(0, 'rgba(28,30,34,0)');
    limb.addColorStop(1, 'rgba(28,30,34,0.10)');
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = limb;
    ctx.fill();
    ctx.strokeStyle = colors.ruleStrong;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // ---- hit testing --------------------------------------------------------
  function inBounds([[w, s], [e, n]], [lon, lat]) {
    if (lat < s || lat > n) return false;
    return w <= e ? lon >= w && lon <= e : lon >= w || lon <= e; // crosses antimeridian
  }

  function featureAt([x, y]) {
    const lonLat = projection.invert([x, y]);
    if (!lonLat || Number.isNaN(lonLat[0])) return null;
    const r = projection.rotate();
    if (d3.geoDistance(lonLat, [-r[0], -r[1]]) > Math.PI / 2) return null; // far side
    for (const f of features) {
      if (inBounds(bounds.get(f.id), lonLat) && d3.geoContains(f, lonLat)) return f.id;
    }
    return null;
  }

  // ---- drag + zoom (versor) -------------------------------------------------
  let v0;
  let q0;
  let r0;
  let pointerCount;
  const cartesianAt = (pt) => {
    const p = projection.invert(pt);
    return p && !Number.isNaN(p[0]) ? versor.cartesian(p) : null;
  };
  function pointerOf(event, el) {
    const t = d3.pointers(event, el);
    if (t.length !== pointerCount) {
      pointerCount = t.length;
      started(event, el, t);
    }
    // Two fingers: rotate around their midpoint.
    return t.length > 1 ? [d3.mean(t, (p) => p[0]), d3.mean(t, (p) => p[1])] : t[0];
  }
  function started(event, el, t = d3.pointers(event.sourceEvent ?? event, el)) {
    const pt = t.length > 1 ? [d3.mean(t, (p) => p[0]), d3.mean(t, (p) => p[1])] : t[0];
    r0 = projection.rotate();
    q0 = versor(r0);
    v0 = pt ? cartesianAt(pt) : null;
  }

  const zoom = d3
    .zoom()
    .scaleExtent(SCALE_EXTENT)
    .clickDistance(4) // a tiny jitter during a click must not count as a drag
    .on('start', function onStart(event) {
      d3.select(canvas).interrupt('rotate');
      if (!event.sourceEvent) return;
      dragging = true;
      pointerCount = undefined;
      callbacks.onInteractStart?.();
      started(event, this);
    })
    .on('zoom', function onZoom(event) {
      k = event.transform.k;
      projection.scale(baseScale * k);
      if (event.sourceEvent && v0) {
        const pt = pointerOf(event.sourceEvent, this);
        if (pt) {
          const v1 = versor.cartesian(projection.rotate(r0).invert(pt));
          const delta = versor.delta(v0, v1);
          projection.rotate(versor.rotation(versor.multiply(q0, delta)));
          if (delta[0] < 0.7) started(event, this); // re-anchor on large moves for stability
        }
      }
      draw();
    })
    .on('end', () => {
      dragging = false;
      canvas.classList.remove('is-dragging');
    });

  const sel = d3.select(canvas).call(zoom).on('dblclick.zoom', null);
  canvas.addEventListener('pointerdown', () => canvas.classList.add('is-dragging'));

  canvas.addEventListener('pointermove', (event) => {
    if (dragging || event.pointerType === 'touch') return;
    const pt = d3.pointer(event, canvas);
    callbacks.onHover(featureAt(pt), event.clientX, event.clientY);
  });
  canvas.addEventListener('pointerleave', () => callbacks.onHover(null));
  canvas.addEventListener('click', (event) => {
    const id = featureAt(d3.pointer(event, canvas));
    if (id) callbacks.onSelect(id, { shiftKey: event.shiftKey });
  });

  // ---- public API -----------------------------------------------------------
  return {
    resize(w, h) {
      if (!w || !h) return;
      width = w;
      height = h;
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      baseScale = Math.min(w, h) / 2 - MARGIN;
      projection.translate([w / 2, h / 2]).scale(baseScale * k);
      hatch = makeHatch();
      draw();
    },
    /** New choropleth classes (e.g. another year): (id) => class index or -1. */
    setClasses(fn) {
      bucket(fn);
      if (width) draw();
    },
    setHighlight(next) {
      highlight = next;
      if (width) draw();
    },
    /** Rotate so `center` ([lon, lat]) faces the viewer. */
    rotateTo(center, { animate = true } = {}) {
      if (!center) return;
      const from = projection.rotate();
      const target = [-center[0], -center[1], 0];
      sel.interrupt('rotate');
      // The globe moves under a stationary pointer: drop the stale hover.
      callbacks.onHover(null);
      if (!animate) {
        projection.rotate(target);
        draw();
        return;
      }
      const a = [-from[0], -from[1]];
      const ip = d3.geoInterpolate(a, center);
      const gamma = d3.interpolate(from[2], 0);
      // ~0.5 s for neighbours, up to 1.4 s for the far side of the globe.
      const duration = 450 + (d3.geoDistance(a, center) / Math.PI) * 950;
      sel
        .transition('rotate')
        .duration(duration)
        .ease(d3.easeCubicInOut)
        .tween('rotate', () => (t) => {
          const [lon, lat] = ip(t);
          projection.rotate([-lon, -lat, gamma(t)]);
          draw();
        });
    },
    /** Keyboard support: rotate by degrees / zoom by a factor. */
    nudge(dLon, dLat) {
      const [l, p, g] = projection.rotate();
      projection.rotate([l + dLon, Math.max(-90, Math.min(90, p + dLat)), g]);
      draw();
    },
    zoomBy(factor) {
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
      sel.interrupt('rotate').on('.zoom', null);
    },
  };
}
