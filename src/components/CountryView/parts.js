/**
 * Split a country into geographic "parts": a main area plus detached areas
 * (Alaska and Hawaii, the Canary Islands, French overseas departments …).
 *
 * WHY: fitting one projection to the whole of the USA or France makes the
 * mainland, where most plants are, tiny. Atlases solve this with insets; we
 * do the same: the main box shows the main area, and every detached area that
 * contains plants gets its own small box, fitted with its own projection.
 * This is done generically from the geometry, with no per-country hand-tuning.
 *
 * METHOD
 * 1. Each polygon of the country gets a lon/lat bounding box.
 * 2. Polygons whose boxes lie within GAP_KM of each other are clustered
 *    (single linkage, union-find). 400 km keeps Corsica with France and
 *    Indonesia's islands together, but separates Alaska (≈700 km from the
 *    contiguous states), Hawaii, the Canaries (≈700 km) and Svalbard.
 * 3. Plants are assigned to the nearest cluster. Plants farther than GAP_KM
 *    from every polygon (rare: remote islands missing from 50m geometry,
 *    far-offshore sites) are clustered on their own, so they are still shown
 *    and never stretch the main map.
 * 4. The main part is the polygon cluster with the most capacity: the box
 *    is "where the power system is" (contiguous USA, metropolitan France,
 *    Peninsular Malaysia, not Borneo). Without plants: the largest land area.
 *    Other parts are kept only if they contain plants (an empty inset adds
 *    noise). Point-only parts are flagged `outsideOutline` so the UI can say
 *    these plants lie outside the mapped outline; that is often a coordinate
 *    error in the source data, which we show rather than hide.
 */
import { geoArea, geoBounds, geoCentroid } from 'd3';

const GAP_KM = 400;
const KM_PER_DEG = 111.32;

const polygonsOf = (geom) =>
  !geom ? [] : geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];

/** Gap between two lon/lat boxes in km (0 if they overlap); antimeridian-aware. */
function gapKm([[w1, s1], [e1, n1]], [[w2, s2], [e2, n2]]) {
  const latGap = Math.max(0, s2 - n1, s1 - n2);
  const E1 = e1 < w1 ? e1 + 360 : e1; // box crosses the antimeridian
  const E2 = e2 < w2 ? e2 + 360 : e2;
  let lonGap = Infinity;
  for (const shift of [-360, 0, 360]) {
    lonGap = Math.min(lonGap, Math.max(0, w2 + shift - E1, w1 - (E2 + shift)));
  }
  const midLat = ((Math.max(s1, s2) + Math.min(n1, n2)) / 2) * (Math.PI / 180);
  return Math.hypot(latGap, lonGap * Math.max(0.05, Math.cos(midLat))) * KM_PER_DEG;
}

function unionFind(n) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  return { find, union: (a, b) => (parent[find(a)] = find(b)) };
}

function groupBy(n, linked) {
  const uf = unionFind(n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (linked(i, j)) uf.union(i, j);
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = uf.find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  }
  return [...groups.values()];
}

/**
 * @returns {{ main: Part, insets: Part[] }} where
 *   Part = { key, polygons: GeoJSON Polygon[], plants: Plant[], mw, area, center: [lon, lat], isMain }
 */
export function computeParts(feature, plants) {
  const polys = polygonsOf(feature?.geometry).map((coordinates) => {
    const geom = { type: 'Polygon', coordinates };
    return { geom, box: geoBounds(geom), area: geoArea(geom) };
  });

  // 1–2. Cluster polygons.
  const clusters = groupBy(polys.length, (i, j) => gapKm(polys[i].box, polys[j].box) < GAP_KM).map((idx) => ({
    polys: idx.map((i) => polys[i]),
    plants: [],
  }));

  // 3. Assign plants to the nearest polygon cluster, or collect as outliers.
  const outliers = [];
  for (const p of plants) {
    const pt = [[p.lon, p.lat], [p.lon, p.lat]];
    let best = null;
    let bestGap = Infinity;
    for (const c of clusters) {
      for (const poly of c.polys) {
        const g = gapKm(pt, poly.box);
        if (g < bestGap) [best, bestGap] = [c, g];
        if (g === 0) break;
      }
      if (bestGap === 0) break;
    }
    if (best && bestGap < GAP_KM) best.plants.push(p);
    else outliers.push(p);
  }
  const box = (p) => [[p.lon, p.lat], [p.lon, p.lat]];
  for (const idx of groupBy(outliers.length, (i, j) => gapKm(box(outliers[i]), box(outliers[j])) < GAP_KM)) {
    clusters.push({ polys: [], plants: idx.map((i) => outliers[i]) });
  }

  // 4. Describe parts, pick the main one.
  const parts = clusters.map((c, i) => {
    const geoms = c.polys.map((p) => p.geom);
    const area = c.polys.reduce((s, p) => s + p.area, 0);
    const mw = c.plants.reduce((s, p) => s + p.mw, 0);
    const shape = geoms.length
      ? { type: 'MultiPolygon', coordinates: geoms.map((g) => g.coordinates) }
      : { type: 'MultiPoint', coordinates: c.plants.map((p) => [p.lon, p.lat]) };
    // Plants stay sorted large → small (inherited from the input order).
    return {
      key: `part-${i}`,
      polygons: geoms,
      plants: c.plants,
      mw,
      area,
      center: geoCentroid(shape),
      outsideOutline: geoms.length === 0,
      isMain: false,
    };
  });
  if (!parts.length) return { main: null, insets: [] };

  const candidates = parts.some((p) => !p.outsideOutline) ? parts.filter((p) => !p.outsideOutline) : parts;
  const main = candidates.reduce((a, b) => (b.mw > a.mw || (b.mw === a.mw && b.area > a.area) ? b : a));
  main.isMain = true;
  const insets = parts.filter((p) => p !== main && p.plants.length > 0).sort((a, b) => b.mw - a.mw);
  return { main, insets };
}
