/**
 * Resource layer: the solar (PVOUT) or wind (capacity factor) field drawn as a
 * quiet background under the plants (T3: where is the resource?).
 *
 * The per-country grids come from scripts/renewables/build_renewables.py as
 * quantised 8-bit PNGs in lat/lon. The plant map uses an azimuthal equal-area
 * projection, so the grid cannot simply be stretched onto it. Instead we
 * INVERSE-PROJECT: for every (block of) screen pixel(s), projection.invert gives
 * lon/lat, which indexes the grid. That is computed once per projection and
 * zoom level (codes per pixel); recolouring (a new slider threshold) is then a
 * cheap pass over that array, with no re-projection.
 *
 * Codes: 0 = outside the country, 1 = inside but no data, 2..(levels+1) = value.
 */

/** Decode a tile's base64 PNG into its code array. */
function decodeTile(tile) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = tile.w;
      c.height = tile.h;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const rgba = g.getImageData(0, 0, tile.w, tile.h).data;
      const codes = new Uint8Array(tile.w * tile.h);
      for (let i = 0; i < codes.length; i++) codes[i] = rgba[i * 4]; // greyscale: R = G = B = code
      resolve({ ...tile, codes });
    };
    img.onerror = reject;
    img.src = `data:image/png;base64,${tile.png}`;
  });
}

const decoded = new WeakMap();
/** Decoded tiles of one resource record (cached on the record object), with sub-level ranks (rankCells). */
export async function decodeResource(record) {
  if (!decoded.has(record)) decoded.set(record, Promise.all(record.tiles.map(decodeTile)).then(rankCells));
  return decoded.get(record);
}

/*
 * SMOOTH "BEST LAND FIRST" ON THE MAP (D68)
 * The grid stores 64 levels over the GLOBAL range, so one country spans only a
 * few levels (Germany's solar: about 5). A threshold on levels can only jump
 * from level to level: 2% and 4% of land looked identical. Instead, the land
 * in use is cut by AREA: all levels above the boundary level, plus the right
 * share of the boundary level's cells. Within a level the cells are ordered by
 * grid distance to better land (land next to better land is likely better:
 * spatial autocorrelation), with a smooth wave as tie-break, so the hatched
 * area grows outward in organic shapes as the slider moves. Which cells inside
 * the boundary level are chosen is an approximation; the total area matches.
 */
const smoothNoise = (x, y) =>
  (Math.sin(x * 0.21 + 1.3) + Math.sin(y * 0.17 + 0.7) + Math.sin((x + y) * 0.11 + 2.1) + Math.sin((x - y) * 0.13 + 0.4)) / 8 + 0.5;

function rankCells(tiles) {
  const areaByCode = new Float64Array(256);
  const byCode = new Map(); // code → [{ key, w, t, i }]
  tiles.forEach((t, ti) => {
    const { w, h, codes } = t;
    const [, s, , n] = t.b;
    const rowW = Float64Array.from({ length: h }, (_, r) => Math.cos(((n - ((r + 0.5) / h) * (n - s)) * Math.PI) / 180)); // relative cell area
    t.sub = new Float32Array(w * h);
    const dist = new Int32Array(w * h);
    const present = new Set();
    for (let i = 0; i < codes.length; i++) if (codes[i] >= 2) present.add(codes[i]);
    for (const c of present) {
      // Multi-source BFS over cells of level c, from those touching better land.
      dist.fill(-1);
      const queue = [];
      for (let i = 0; i < codes.length; i++) {
        if (codes[i] !== c) continue;
        const r = (i / w) | 0;
        const col = i - r * w;
        if ((col > 0 && codes[i - 1] > c) || (col < w - 1 && codes[i + 1] > c) || (r > 0 && codes[i - w] > c) || (r < h - 1 && codes[i + w] > c)) {
          dist[i] = 0;
          queue.push(i);
        }
      }
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q];
        const r = (i / w) | 0;
        const col = i - r * w;
        for (const j of [col > 0 ? i - 1 : -1, col < w - 1 ? i + 1 : -1, r > 0 ? i - w : -1, r < h - 1 ? i + w : -1]) {
          if (j >= 0 && codes[j] === c && dist[j] < 0) {
            dist[j] = dist[i] + 1;
            queue.push(j);
          }
        }
      }
      if (!byCode.has(c)) byCode.set(c, []);
      const list = byCode.get(c);
      for (let i = 0; i < codes.length; i++) {
        if (codes[i] !== c) continue;
        const r = (i / w) | 0;
        const wt = rowW[r];
        areaByCode[c] += wt;
        // Unreachable cells (no better land in their patch) come last, ordered by the smooth wave alone.
        list.push({ key: (dist[i] < 0 ? 1e6 : dist[i]) + 3 * smoothNoise(i - r * w, r), w: wt, t: ti, i });
      }
    }
  });
  // Within each level: cumulative area share in key order → sub ∈ [0, 1).
  for (const [c, list] of byCode) {
    list.sort((a, b) => a.key - b.key);
    let acc = 0;
    for (const e of list) {
      tiles[e.t].sub[e.i] = acc / areaByCode[c];
      acc += e.w;
    }
  }
  const total = areaByCode.reduce((s, v) => s + v, 0);
  return Object.assign(tiles, { areaByCode, total });
}

/**
 * The cut that puts `share` of the gridded land in use, best land first:
 * { code, frac } = every level above `code`, plus the first `frac` (by area) of level `code`.
 */
export function areaCutoff(tiles, share) {
  if (share == null || !(share > 0) || !tiles?.total) return null;
  let need = Math.min(1, share) * tiles.total;
  for (let c = 255; c >= 2; c--) {
    const a = tiles.areaByCode[c];
    if (!a) continue;
    if (need <= a) return { code: c, frac: need / a };
    need -= a;
  }
  return { code: 2, frac: 1 };
}
const inCut = (cut, code, sub) => cut != null && (code > cut.code || (code === cut.code && sub < cut.frac));

/** Code → value in the resource's unit (null for outside / no data). */
export function codeToValue(code, record) {
  if (code < 2) return null;
  return ((code - 2) / (record.levels - 1)) * record.qmax;
}

/**
 * Grid code under every STEP×STEP block of the map at the given zoom transform.
 * @returns {{codes: Uint8Array, cols: number, rows: number, step: number, transform}}
 */
export function sampleScreen(tiles, projection, transform, width, height, step = 2) {
  const cols = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  const codes = new Uint8Array(cols * rows);
  const subs = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [bx, by] = transform.invert([c * step + step / 2, r * step + step / 2]);
      const ll = projection.invert([bx, by]);
      if (!ll) continue;
      const [lon, lat] = ll;
      for (const t of tiles) {
        const [w, s, e, n] = t.b;
        if (lon < w || lon >= e || lat <= s || lat > n) continue;
        const tc = Math.floor(((lon - w) / (e - w)) * t.w);
        const tr = Math.floor(((n - lat) / (n - s)) * t.h);
        const code = t.codes[tr * t.w + tc];
        if (code) {
          codes[r * cols + c] = code;
          if (t.sub) subs[r * cols + c] = t.sub[tr * t.w + tc];
          break;
        }
      }
    }
  }
  return { codes, subs, cols, rows, step, transform };
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/**
 * Paint sampled codes into an offscreen canvas (one pixel per block).
 * @param classOf   (value) => class index into ramp
 * @param cuts      { pot, nw } area cut-offs (areaCutoff): pot = the estimated potential land
 *                  (accent hatch), nw = land used by the plan's NEW build (solid accent tint)
 */
export function paint(sample, record, { ramp, classOf, noData, accent, cuts }) {
  const { codes, subs, cols, rows } = sample;
  const off = document.createElement('canvas');
  off.width = cols;
  off.height = rows;
  const g = off.getContext('2d');
  const img = g.createImageData(cols, rows);
  const rampRgb = ramp.map(hexToRgb);
  const nd = hexToRgb(noData);
  const ac = hexToRgb(accent);
  // Pre-compute colour per code (≤ 66 codes), so the pixel loop is a lookup.
  const lut = new Array(256).fill(null);
  const lutNew = new Array(256).fill(null); // solid accent tint = new build
  for (let code = 1; code < 256; code++) {
    const v = codeToValue(code, record);
    if (code === 1) {
      lut[code] = null; // no data: hatched below
      continue;
    }
    if (v == null) continue;
    const rgb = rampRgb[classOf(v)];
    lut[code] = rgb;
    lutNew[code] = rgb.map((x, k) => Math.round(x * 0.45 + ac[k] * 0.55));
  }
  const pot = cuts?.pot ?? null;
  const nw = cuts?.nw ?? null;
  const acc = ac;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const code = codes[i];
      if (!code) continue;
      let rgb = lut[code];
      // No data: light background with a sparse diagonal hatch (never drawn as a low value).
      if (!rgb) rgb = (r + c) % 4 === 0 ? nd : [250, 249, 246];
      else if (inCut(nw, code, subs[i])) rgb = lutNew[code];
      // Potential land: accent diagonal hatch over the ramp colour (the ramp stays readable).
      else if ((r - c) % 3 === 0 && inCut(pot, code, subs[i])) rgb = acc;
      img.data[i * 4] = rgb[0];
      img.data[i * 4 + 1] = rgb[1];
      img.data[i * 4 + 2] = rgb[2];
      img.data[i * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return off;
}

/** Draw a painted layer at the current zoom transform (it was sampled at sample.transform). */
export function drawLayer(ctx, off, sample, transform, width, height, dpr) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!off) return;
  const t0 = sample.transform;
  const kr = transform.k / t0.k;
  ctx.save();
  ctx.translate(transform.x - t0.x * kr, transform.y - t0.y * kr);
  ctx.scale(kr, kr);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, sample.cols * sample.step, sample.rows * sample.step);
  ctx.restore();
}

/**
 * Class breaks: 6 equal-width classes over the country's own value range
 * (2nd–98th percentile by area from the yield table), so differences WITHIN
 * the country are visible; the legend shows the real values.
 */
export function classBreaks(record, n) {
  const table = record.table; // [value, km2], best first
  const total = table.reduce((s, [, a]) => s + a, 0);
  if (!total) return null;
  const at = (q) => {
    let acc = 0;
    for (let i = table.length - 1; i >= 0; i--) {
      acc += table[i][1];
      if (acc >= q * total) return table[i][0];
    }
    return table[0][0];
  };
  let lo = at(0.02);
  let hi = at(0.98);
  if (hi - lo < 1e-6) {
    lo -= 0.01;
    hi += 0.01;
  }
  const step = (hi - lo) / n;
  const breaks = Array.from({ length: n - 1 }, (_, i) => lo + step * (i + 1));
  const classOf = (v) => {
    let k = 0;
    while (k < breaks.length && v >= breaks[k]) k++;
    return k;
  };
  return { lo, hi, breaks, classOf };
}
