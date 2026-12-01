import fs from 'node:fs';
import path from 'node:path';
import { geoBounds } from 'd3';

const CELL = 5;
const MIN_FLOW = 10;
const MIN_VERTEX_SPACING = 0.002; // degrees, keeping the endpoints of every reach

function countryIndex(features) {
  const cells = new Map();
  for (const { id, geometry } of features) {
    if (!geometry) continue;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const coordinates of polygons) {
      const [[west, south], [east, north]] = geoBounds({ type: 'Polygon', coordinates });
      const spans = west <= east ? [[west, east]] : [[west, 180], [-180, east]];
      for (const [w, e] of spans) {
        const box = { id, w: w - 0.02, e: e + 0.02, s: south - 0.02, n: north + 0.02 };
        for (let x = Math.floor(box.w / CELL); x <= Math.floor(box.e / CELL); x++) {
          for (let y = Math.floor(box.s / CELL); y <= Math.floor(box.n / CELL); y++) {
            const key = x * 100 + y;
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push(box);
          }
        }
      }
    }
  }
  return cells;
}

function matchingCountries(cells, [w, s, e, n]) {
  const ids = new Set();
  for (let x = Math.floor(w / CELL); x <= Math.floor(e / CELL); x++) {
    for (let y = Math.floor(s / CELL); y <= Math.floor(n / CELL); y++) {
      for (const box of cells.get(x * 100 + y) ?? []) {
        if (w <= box.e && e >= box.w && s <= box.n && n >= box.s) ids.add(box.id);
      }
    }
  }
  return ids;
}

function read(fd, length, offset) {
  const buffer = Buffer.allocUnsafe(length);
  if (fs.readSync(fd, buffer, 0, length, offset) !== length) throw new Error('Truncated HydroRIVERS input.');
  return buffer;
}

/** Build country subsets from the WGS84 PolyLine shapefile. The map clips to the country outline. */
export function buildRivers(base, features, outDir) {
  const files = ['shp', 'shx', 'dbf'].map((ext) => `${base}.${ext}`);
  if (!files.every((file) => fs.existsSync(file))) return null;

  const index = fs.readFileSync(files[1]);
  const cells = countryIndex(features);
  const countries = new Map();
  const shp = fs.openSync(files[0], 'r');
  try {
    const dbf = fs.openSync(files[2], 'r');
    try {
      const prefix = read(dbf, 32, 0);
      const count = prefix.readUInt32LE(4);
      const headerLength = prefix.readUInt16LE(8);
      const rowLength = prefix.readUInt16LE(10);
      const header = read(dbf, headerLength, 0);
      let flowOffset = 1;
      let flowWidth = 0;
      for (let i = 32; i + 32 <= headerLength && header[i] !== 13; i += 32) {
        const name = header.toString('ascii', i, i + 11).split('\0')[0].trim();
        if (name === 'DIS_AV_CMS') {
          flowWidth = header[i + 16];
          break;
        }
        flowOffset += header[i + 16];
      }
      if (!flowWidth || index.length !== 100 + count * 8 || index.readInt32LE(32) !== 3) {
        throw new Error('Expected matching HydroRIVERS PolyLine and discharge files.');
      }

      const batchSize = 32768;
      let record = Buffer.allocUnsafe(4096);
      for (let first = 0; first < count; first += batchSize) {
        const rows = Math.min(batchSize, count - first);
        const batch = read(dbf, rows * rowLength, headerLength + first * rowLength);
        for (let row = 0; row < rows; row++) {
          const offset = row * rowLength;
          if (batch[offset] === 42) continue;
          const flow = Number(batch.toString('ascii', offset + flowOffset, offset + flowOffset + flowWidth));
          if (!(flow >= MIN_FLOW)) continue;
          const entry = 100 + (first + row) * 8;
          const size = index.readUInt32BE(entry + 4) * 2;
          if (size < 44) continue;
          if (size > record.length) record = Buffer.allocUnsafe(size);
          const position = index.readUInt32BE(entry) * 2 + 8;
          if (fs.readSync(shp, record, 0, size, position) !== size) throw new Error('Truncated HydroRIVERS geometry.');
          if (record.readInt32LE(0) !== 3) continue;
          const ids = matchingCountries(cells, [4, 12, 20, 28].map((at) => record.readDoubleLE(at)));
          if (!ids.size) continue;
          const parts = record.readInt32LE(36);
          const points = record.readInt32LE(40);
          const pointOffset = 44 + parts * 4;
          const lines = [];
          for (let part = 0; part < parts; part++) {
            const start = record.readInt32LE(44 + part * 4);
            const end = part + 1 === parts ? points : record.readInt32LE(48 + part * 4);
            const line = [];
            for (let i = start; i < end; i++) {
              const p = pointOffset + i * 16;
              const lon = Math.round(record.readDoubleLE(p) * 1e4) / 1e4;
              const lat = Math.round(record.readDoubleLE(p + 8) * 1e4) / 1e4;
              const previous = line.at(-1);
              if (!previous || Math.abs(lon - previous[0]) >= MIN_VERTEX_SPACING ||
                  Math.abs(lat - previous[1]) >= MIN_VERTEX_SPACING ||
                  (i === end - 1 && (lon !== previous[0] || lat !== previous[1]))) line.push([lon, lat]);
            }
            if (line.length >= 2) lines.push(line);
          }
          const level = flow >= 1000 ? 2 : flow >= 100 ? 1 : 0;
          for (const id of ids) {
            if (!countries.has(id)) countries.set(id, [[], [], []]);
            countries.get(id)[level].push(...lines);
          }
        }
      }
    } finally {
      fs.closeSync(dbf);
    }
  } finally {
    fs.closeSync(shp);
  }

  fs.mkdirSync(outDir, { recursive: true });
  for (const [iso3, groups] of countries) {
    const data = groups.map((coordinates) => ({ type: 'MultiLineString', coordinates }));
    fs.writeFileSync(path.join(outDir, `${iso3}.json`), JSON.stringify(data));
  }
  return [...countries.keys()];
}
