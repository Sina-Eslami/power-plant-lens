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
/** Decoded tiles of one resource record (cached on the record object). */
export async function decodeResource(record) {
  if (!decoded.has(record)) decoded.set(record, Promise.all(record.tiles.map(decodeTile)));
  return decoded.get(record);
}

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
          break;
        }
      }
    }
  }
  return { codes, cols, rows, step, transform };
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/**
 * Paint sampled codes into an offscreen canvas (one pixel per block).
 * @param classOf   (value) => class index into ramp
 * @param inUse     optional (value) => 0 | 1 | 2: 1 = inside the estimated potential land (accent
 *                  hatch), 2 = land used by the plan's NEW build (solid accent tint)
 */
export function paint(sample, record, { ramp, classOf, noData, accent, inUse }) {
  const { codes, cols, rows } = sample;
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
  const level = new Uint8Array(256);
  for (let code = 1; code < 256; code++) {
    const v = codeToValue(code, record);
    if (code === 1) {
      lut[code] = null; // no data: hatched below
      continue;
    }
    if (v == null) continue;
    let rgb = rampRgb[classOf(v)];
    level[code] = inUse ? inUse(v) : 0;
    if (level[code] === 2) rgb = rgb.map((x, k) => Math.round(x * 0.45 + ac[k] * 0.55)); // solid accent = new build
    lut[code] = rgb;
  }
  const acc = ac;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const code = codes[i];
      if (!code) continue;
      let rgb = lut[code];
      // No data: light background with a sparse diagonal hatch (never drawn as a low value).
      if (!rgb) rgb = (r + c) % 4 === 0 ? nd : [250, 249, 246];
      // Potential land: accent diagonal hatch over the ramp colour (the ramp stays readable).
      else if (level[code] === 1 && (r - c) % 3 === 0) rgb = acc;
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
