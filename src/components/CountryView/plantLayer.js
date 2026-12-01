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
 *
 * SHAPE FILL = AGE KNOWN: filled disc = commissioning year known; hollow ring
 * = unknown (50.06% of all plants). Fill/no-fill is a separable channel from
 * hue and size, so the age uncertainty is visible without hiding the plant.
 *
 * MARKS ON TOP: basket = accent ring (selection colour), hover = ink ring,
 * brush = everything outside the brush is faded (focus + context).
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

/**
 * @param visible  Uint8Array, 1 = drawn (fuel filters); hidden plants are also not hoverable
 * @param brushed  null, or Uint8Array 1 = inside the brush; the rest is dimmed
 * @param basket   Set of plant indices in the phase-out basket
 * @param hovered  index of the hovered plant (shared across views) or null
 */
export function drawPlants(ctx, { plants, projected, transform, radius, color, width, height, dpr, visible, brushed, basket, hovered, colors, labels = false }) {
  const { x, y } = projected;
  const { k, x: tx, y: ty } = transform;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const onScreen = (sx, sy, r) => sx > -r && sx < width + r && sy > -r && sy < height + r;

  // Two passes when brushing: dimmed context first, brushed plants on top.
  const passes = brushed ? [0, 1] : [null];
  for (const pass of passes) {
    for (let i = 0; i < plants.length; i++) {
      if (!visible[i]) continue;
      if (pass !== null && brushed[i] !== pass) continue;
      const sx = tx + k * x[i];
      const sy = ty + k * y[i];
      const r = radius(plants[i].mw);
      if (!onScreen(sx, sy, r)) continue;
      const fuel = color(plants[i].group);
      const dim = pass === 0;
      if (plants[i].year != null) {
        // Known commissioning year: filled disc + dark hairline (keeps pale hues legible).
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, 2 * Math.PI);
        ctx.globalAlpha = dim ? 0.12 : 0.85;
        ctx.fillStyle = fuel;
        ctx.fill();
        if (!dim) {
          ctx.globalAlpha = 1;
          ctx.lineWidth = 0.6;
          ctx.strokeStyle = colors.stroke;
          ctx.stroke();
        }
      } else {
        // Unknown commissioning year: HOLLOW ring (Rule 3: never drawn as if age 0, never dropped).
        ctx.globalAlpha = dim ? 0.15 : 1;
        const rh = Math.max(r, 2.25); // smallest ring that still shows a hole
        if (!dim) {
          ctx.beginPath();
          ctx.arc(sx, sy, rh, 0, 2 * Math.PI);
          ctx.lineWidth = 0.6;
          ctx.strokeStyle = colors.stroke;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.5, rh - 0.9), 0, 2 * Math.PI);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = fuel;
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;

  const ring = (i, color, width, gap) => {
    if (i == null || !plants[i] || !visible[i]) return;
    const sx = tx + k * x[i];
    const sy = ty + k * y[i];
    const r = radius(plants[i].mw) + gap;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 2 * Math.PI);
    ctx.lineWidth = width + 2.5;
    ctx.strokeStyle = colors.halo;
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  // Phase-out basket: the selection accent, the strongest mark on the map.
  for (const i of basket) ring(i, colors.accent, 2, 2.5);
  // Hover (linked across plant views): ink ring, so it never looks like a basket mark.
  ring(hovered, colors.ink, 1.5, basket.has(hovered) ? 5.5 : 2.5);

  // Presentation callouts: name + capacity next to each basket plant (largest first,
  // max 25, skipping labels that would overlap one already placed).
  if (labels && basket.size) {
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const placed = [];
    const order = [...basket].filter((i) => visible[i]).sort((a, b) => plants[b].mw - plants[a].mw).slice(0, 25);
    for (const i of order) {
      const p = plants[i];
      const text = `${p.name} · ${Math.round(p.mw).toLocaleString('en')} MW`;
      const w = ctx.measureText(text).width;
      const r = radius(p.mw) + 6;
      const cx = tx + k * x[i];
      const cy = ty + k * y[i];
      // Candidate positions: right, left, above, below; the first that fits wins.
      const candidates = [
        [cx + r, cy], [cx - r - w, cy], [cx - w / 2, cy - r - 6], [cx - w / 2, cy + r + 6],
      ];
      const fits = ([lx, ly]) => {
        const b = [lx - 2, ly - 8, lx + w + 2, ly + 8];
        return b[0] >= 2 && b[2] <= width - 2 && b[1] >= 2 && b[3] <= height - 2 &&
          !placed.some((q) => !(b[2] < q[0] || b[0] > q[2] || b[3] < q[1] || b[1] > q[3]));
      };
      const pos = candidates.find(fits);
      if (!pos) continue;
      const [lx, ly] = pos;
      const box = [lx - 2, ly - 8, lx + w + 2, ly + 8];
      placed.push(box);
      ctx.lineWidth = 4;
      ctx.strokeStyle = colors.halo;
      ctx.strokeText(text, lx, ly);
      ctx.fillStyle = colors.ink;
      ctx.fillText(text, lx, ly);
    }
  }
}

/**
 * Index of the plant under screen point [mx, my], or null. If several overlap,
 * returns the one drawn on top (the smallest), matching what the user sees.
 */
export function plantAt({ plants, projected, transform, radius, visible }, [mx, my], tolerance = 3) {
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
        if (visible[i] && d <= radius(plants[i].mw) + tolerance && (best === null || i > best)) best = i;
      } while ((n = n.next));
    }
    return x0 > ux + reach || x1 < ux - reach || y0 > uy + reach || y1 < uy - reach;
  });
  return best;
}

/**
 * Proposed plants (D69): diamonds in the technology's fuel colour with an ink
 * outline and a name label, so they read as "new, not existing" (circles are
 * existing plants). `preview` = the site being placed: dashed, not filled.
 */
export function drawProposals(ctx, { proposals, preview, projection, transform, colorOf, colors, dpr }) {
  const { k, x: tx, y: ty } = transform;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const diamond = (sx, sy, s) => {
    ctx.beginPath();
    ctx.moveTo(sx, sy - s); ctx.lineTo(sx + s, sy); ctx.lineTo(sx, sy + s); ctx.lineTo(sx - s, sy); ctx.closePath();
  };
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  for (const p of proposals) {
    if (p.lon == null) continue; // not placed yet
    const xy = projection([p.lon, p.lat]);
    if (!xy) continue;
    const sx = tx + k * xy[0];
    const sy = ty + k * xy[1];
    diamond(sx, sy, 8);
    ctx.fillStyle = colorOf(p.tech); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = colors.halo; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = colors.ink; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = colors.halo; ctx.strokeText(p.name, sx + 12, sy);
    ctx.fillStyle = colors.ink; ctx.fillText(p.name, sx + 12, sy);
  }
  if (preview) {
    const xy = projection(preview.point);
    if (xy) {
      const sx = tx + k * xy[0];
      const sy = ty + k * xy[1];
      diamond(sx, sy, 9);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 2; ctx.strokeStyle = preview.valid ? colors.accent : colors.warning; ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}
