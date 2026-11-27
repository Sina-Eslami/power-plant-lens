/**
 * Plant layer: draws plants on <canvas> and finds the plant under the pointer.
 *
 * WHY CANVAS: the USA alone has ~9,600 plants in its main area. As SVG that is
 * 9,600 DOM nodes re-laid-out on every zoom frame, which stutters. Canvas
 * redraws all circles in a few milliseconds. The cost is hit-testing, which
 * we do ourselves with a d3.quadtree.
 *
 * SEMANTIC ZOOM: on zoom, plant POSITIONS are transformed, but circle RADII
 * stay the same. Zooming in therefore separates overlapping plants instead of
 * inflating them, and the size legend stays valid at every zoom level.
 *
 * DRAW ORDER: plants arrive sorted large → small, so small plants are drawn
 * last, on top, and are never hidden under large ones. Fill is slightly
 * transparent so overlaps stay visible; a thin dark stroke keeps pale hues
 * (solar yellow, wind sky blue) legible on the light map.
 */
import { quadtree } from 'd3';
import { R_MAX } from './encoding.js';

/** Project plants once per projection; returns parallel arrays for speed. */
export function projectPlants(plants, projection) {
  const x = new Float32Array(plants.length);
  const y = new Float32Array(plants.length);
  plants.forEach((p, i) => {
    const xy = projection([p.lon, p.lat]) ?? [NaN, NaN];
    x[i] = xy[0];
    y[i] = xy[1];
  });
  const tree = quadtree()
    .x((i) => x[i])
    .y((i) => y[i])
    .addAll(plants.map((_, i) => i).filter((i) => Number.isFinite(x[i])));
  return { x, y, tree };
}

export function drawPlants(ctx, { plants, projected, transform, radius, color, width, height, dpr, highlight, strokeColor, accent }) {
  const { x, y } = projected;
  const { k, x: tx, y: ty } = transform;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = strokeColor;
  for (let i = 0; i < plants.length; i++) {
    const sx = tx + k * x[i];
    const sy = ty + k * y[i];
    const r = radius(plants[i].mw);
    if (!(sx > -r && sx < width + r && sy > -r && sy < height + r)) continue; // cull off-screen
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = color(plants[i].group);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
  if (highlight != null && plants[highlight]) {
    const sx = tx + k * x[highlight];
    const sy = ty + k * y[highlight];
    const r = radius(plants[highlight].mw) + 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 2 * Math.PI);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }
}

/**
 * Index of the plant under screen point [mx, my], or null. If several overlap,
 * returns the one drawn on top (the smallest), matching what the user sees.
 */
export function plantAt({ plants, projected, transform, radius }, [mx, my], tolerance = 3) {
  const { x, y, tree } = projected;
  const [ux, uy] = transform.invert([mx, my]);
  const reach = (R_MAX + tolerance) / transform.k;
  let best = null;
  tree.visit((node, x0, y0, x1, y1) => {
    if (!node.length) {
      let n = node;
      do {
        const i = n.data;
        const d = Math.hypot(x[i] - ux, y[i] - uy) * transform.k;
        if (d <= radius(plants[i].mw) + tolerance && (best === null || i > best)) best = i;
      } while ((n = n.next));
    }
    return x0 > ux + reach || x1 < ux - reach || y0 > uy + reach || y1 < uy - reach;
  });
  return best;
}
