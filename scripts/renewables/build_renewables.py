"""
build_renewables.py: solar and wind resource rasters -> small per-country files.

Reads ONLY local files (the atlases' terms forbid automated bulk downloads; see
README for where to download them by hand):
  data/PVOUT.tif               Global Solar Atlas, PVOUT, long-term average of
                               daily totals, kWh/kWp per day (fixed-tilt PV)
  data/cf_iec2_cog_100m.tif    Global Wind Atlas, capacity factor of an IEC
                               class 2 turbine at 100 m, fraction 0-1
  public/data/world.topo.json  country shapes (made by `npm run data` first)
  public/data/plants/*.json    plant coordinates (made by `npm run data` first)

Writes (small enough to commit, so the dashboard runs without the rasters):
  data/derived/renewables/<ISO3>.json   per country and resource:
      - display grid(s): quantised 8-bit PNG (base64) + bounds, at most
        ~300 x 300 cells per part of the country (adaptive cell size);
      - yield table: area (km2) per yield bin, best bin first; enough for the
        potential calculator, so the browser never handles the raw raster;
      - coverage: area with data vs. total land area.
  data/derived/renewables/plant-sites.json   site PVOUT and wind CF per plant,
      sampled at the plant's coordinates from the FULL-resolution rasters.
  data/derived/renewables/index.json    run metadata and data-quality report.

Design choices (see DESIGN_LOG.md):
  - Never load a full raster: every read is windowed and decimated, so GDAL
    serves it from the file's overviews (average resampling).
  - Cell areas are true areas on the sphere: a lat/lon cell shrinks with cos(lat).
  - "No data" (e.g. solar north of 65 N) stays no data: quantised as its own
    code, never 0, and excluded from the yield table; partial coverage is reported.
  - The wind raster has a handful of slightly negative CFs (min -0.011);
    physically impossible, so they are clipped to 0 and counted.

Run:  .venv/bin/python scripts/renewables/build_renewables.py
"""
from __future__ import annotations

import base64
import io
import json
import math
import time
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.windows import from_bounds

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data' / 'derived' / 'renewables'
EARTH_R_KM = 6371.0088

RESOURCES = {
    'solar': {
        'path': ROOT / 'data' / 'PVOUT.tif',
        'unit': 'kWh/kWp/day',
        'qmax': 7.5,  # quantisation range [0, qmax]; global max is 6.58
        'clip_negative': False,
        'source': 'Global Solar Atlas 2.0 (Solargis), PVOUT long-term average of daily totals, data period up to 2025 (file dated 2026-04)',
    },
    'wind': {
        'path': ROOT / 'data' / 'cf_iec2_cog_100m.tif',
        'unit': 'capacity factor (0-1)',
        'qmax': 1.0,
        'clip_negative': True,
        'source': 'Global Wind Atlas 4.0 (DTU / World Bank), capacity factor IEC class 2 at 100 m (the file carries no version tag; 4.0 is the version current at download, 2026)',
    },
}
DISPLAY_MAX = 300   # cells along the longer side of a part's display grid
TABLE_MAX = 1200    # finer grid for the yield table (more faithful tails)
BINS = 200          # yield bins over [0, qmax]
CLUSTER_GAP_DEG = 3.0

# Display code: 0 = outside the country (transparent), 1 = inside but no data,
# 2..65 = value in 64 levels, linear over [0, qmax]. 64 levels are far more
# than the map's 6 colour classes need, and compress ~3x better than 254; the
# potential numbers do NOT use these codes (they use the full-precision table).
LEVELS = 64
def quantise(v: np.ndarray, qmax: float) -> np.ndarray:
    return (2 + np.round(np.clip(v, 0, qmax) / qmax * (LEVELS - 1))).astype(np.uint8)


def split_antimeridian(poly, report=None, iso3=None):
    """world-atlas polygons are SPHERICAL: a ring may cross the 180° meridian
    (mainland Russia through Chukotka; Wrangel Island; Fiji, ...). Shapely is
    PLANAR, so such a ring would span lon -180..180 and become a band around the
    whole globe. Shift it to 0..360°, cut at 180°, and shift the eastern piece
    back to -180..: two planar polygons that cover exactly the same land."""
    from shapely.affinity import translate
    from shapely.geometry import Polygon, box
    xs = [x for x, _ in poly.exterior.coords]
    if max(xs) - min(xs) <= 180:
        return [poly]
    shift = lambda ring: [((x + 360) if x < 0 else x, y) for x, y in ring]
    shifted = Polygon(shift(poly.exterior.coords), [shift(r.coords) for r in poly.interiors])
    if not shifted.is_valid:
        shifted = shifted.buffer(0)
    west = shifted.intersection(box(-1, -90, 180, 90))
    east = translate(shifted.intersection(box(180, -90, 361, 90)), xoff=-360)
    if report is not None:
        report.append(iso3)
    out = []
    for g in (west, east):
        out.extend([q for q in getattr(g, 'geoms', [g]) if q.geom_type == 'Polygon' and not q.is_empty])
    return out


SPLIT_REPORT = []


def polygon_clusters(geom, iso3=None):
    """Group a country's polygons into parts whose bounding boxes lie within
    CLUSTER_GAP_DEG of each other (union-find). Polygons crossing the
    antimeridian are split first (split_antimeridian), so no part wraps."""
    raw = list(geom.geoms) if geom.geom_type == 'MultiPolygon' else [geom]
    polys = [q for p in raw for q in split_antimeridian(p, SPLIT_REPORT, iso3)]
    parent = list(range(len(polys)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    b = [p.bounds for p in polys]
    for i in range(len(polys)):
        for j in range(i + 1, len(polys)):
            if (b[i][0] - CLUSTER_GAP_DEG <= b[j][2] and b[j][0] - CLUSTER_GAP_DEG <= b[i][2]
                    and b[i][1] - CLUSTER_GAP_DEG <= b[j][3] and b[j][1] - CLUSTER_GAP_DEG <= b[i][3]):
                parent[find(i)] = find(j)
    groups = {}
    for i, p in enumerate(polys):
        groups.setdefault(find(i), []).append(p)
    from shapely.geometry import MultiPolygon
    return [MultiPolygon(g) for g in groups.values()]


def row_areas_km2(north: float, size: float, ny: int) -> np.ndarray:
    """True area of one lat/lon cell in each row: R^2 * dlon * (sin(lat1) - sin(lat2))."""
    lat_edges = np.radians(north - size * np.arange(ny + 1))
    return EARTH_R_KM ** 2 * math.radians(size) * np.abs(np.sin(lat_edges[:-1]) - np.sin(lat_edges[1:]))


def read_grid(ds, bounds, max_cells):
    """Read the country part on a grid of at most max_cells along its longer side
    (never finer than the raster itself). Rows/columns outside the raster's
    extent stay NaN (= no data)."""
    w, s, e, n = bounds
    native = ds.res[0]
    size = max(native, max(e - w, n - s) / max_cells)
    nx = max(1, math.ceil((e - w) / size))
    ny = max(1, math.ceil((n - s) / size))
    e, s = w + nx * size, n - ny * size
    grid = np.full((ny, nx), np.nan, dtype=np.float32)
    # Part of the grid that lies inside the raster (whole cells only).
    db = ds.bounds
    r0 = max(0, math.ceil((n - db.top) / size - 1e-9))
    r1 = min(ny, math.floor((n - db.bottom) / size + 1e-9))
    c0 = max(0, math.ceil((db.left - w) / size - 1e-9))
    c1 = min(nx, math.floor((db.right - w) / size + 1e-9))
    if r1 > r0 and c1 > c0:
        win = from_bounds(w + c0 * size, n - r1 * size, w + c1 * size, n - r0 * size, ds.transform)
        resampling = Resampling.average if size > native * 1.01 else Resampling.nearest
        grid[r0:r1, c0:c1] = ds.read(1, window=win, out_shape=(r1 - r0, c1 - c0), resampling=resampling).astype(np.float32)
    return grid, (w, s, e, n), size


def inside_mask(geom, shape, west, north, size):
    t = from_origin(west, north, size, size)
    m = geometry_mask([geom], out_shape=shape, transform=t, invert=True)
    if not m.any():  # islands smaller than one cell: keep the cells they touch
        m = geometry_mask([geom], out_shape=shape, transform=t, invert=True, all_touched=True)
    return m


def png_b64(codes: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(codes, mode='L').save(buf, format='PNG', optimize=True)
    return base64.b64encode(buf.getvalue()).decode('ascii')


def process_country(geom, ds, cfg, stats, iso3=None):
    qmax = cfg['qmax']
    tiles = []
    hist_area = np.zeros(BINS)
    hist_sum = np.zeros(BINS)
    inside_km2 = valid_km2 = 0.0
    for part in polygon_clusters(geom, iso3):
        # Display grid (coarse, adaptive).
        g, (w, s, e, n), size = read_grid(ds, part.bounds, DISPLAY_MAX)
        m = inside_mask(part, g.shape, w, n, size)
        if cfg['clip_negative']:
            g = np.where(g < 0, 0, g)
        codes = np.zeros(g.shape, np.uint8)
        codes[m] = 1
        ok = m & np.isfinite(g)
        codes[ok] = quantise(g[ok], qmax)
        if m.sum() >= 1:
            tiles.append({'b': [round(w, 5), round(s, 5), round(e, 5), round(n, 5)], 'w': g.shape[1], 'h': g.shape[0], 'png': png_b64(codes)})
        # Yield table grid (finer).
        t, (tw, ts, te, tn), tsize = read_grid(ds, part.bounds, TABLE_MAX)
        tm = inside_mask(part, t.shape, tw, tn, tsize)
        if cfg['clip_negative']:
            stats['negative_cells'] += int(np.nansum(t[tm] < 0))
            t = np.where(t < 0, 0, t)
        areas = np.broadcast_to(row_areas_km2(tn, tsize, t.shape[0])[:, None], t.shape)
        inside_km2 += float(areas[tm].sum())
        tok = tm & np.isfinite(t)
        valid_km2 += float(areas[tok].sum())
        v = t[tok]
        a = areas[tok]
        idx = np.clip((v / qmax * BINS).astype(int), 0, BINS - 1)
        np.add.at(hist_area, idx, a)
        np.add.at(hist_sum, idx, a * v)
    nz = np.nonzero(hist_area)[0][::-1]  # best yield first
    table = [[round(float(hist_sum[i] / hist_area[i]), 4), round(float(hist_area[i]), 2)] for i in nz]
    return {
        'unit': cfg['unit'],
        'qmax': qmax,
        'levels': LEVELS,
        'tiles': tiles,
        # [mean value in bin, area km2], sorted best -> worst. Cumulative area is a running sum in the browser.
        'table': table,
        'insideKm2': round(inside_km2, 1),
        'validKm2': round(valid_km2, 1),
    }


def sample_plants(datasets):
    """Site values at each plant, from the full-resolution rasters (point reads)."""
    plants = []
    for f in sorted((ROOT / 'public' / 'data' / 'plants').glob('*.json')):
        for p in json.loads(f.read_text()):
            plants.append((p['id'], p['lon'], p['lat']))
    # Sort by location so consecutive reads hit the same compressed blocks.
    plants.sort(key=lambda p: (round(-p[2], 0), p[1]))
    coords = [(lon, lat) for _, lon, lat in plants]
    out = {pid: [None, None] for pid, _, _ in plants}
    for k, key in enumerate(['solar', 'wind']):
        ds = datasets[key]
        for (pid, _, _), val in zip(plants, ds.sample(coords, indexes=1, masked=True)):
            v = val[0]
            if np.ma.is_masked(v) or not np.isfinite(v):
                continue
            out[pid][k] = round(float(v) * 365, 0) if key == 'solar' else round(max(0.0, float(v)), 3)
    return out, len(plants)


def main():
    t0 = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    topo = ROOT / 'public' / 'data' / 'world.topo.json'
    shapes = gpd.pd.concat([gpd.read_file(topo, layer='countries'), gpd.read_file(topo, layer='territories')])
    shapes = shapes[~shapes.geometry.is_empty]
    datasets = {k: rasterio.open(cfg['path']) for k, cfg in RESOURCES.items()}
    stats = {'negative_cells': 0}
    report = {'partialCoverage': {'solar': [], 'wind': []}, 'noCoverage': {'solar': [], 'wind': []}}
    sizes = 0
    for _, row in shapes.iterrows():
        iso3 = row['id']
        rec = {'iso3': iso3, 'name': row['name']}
        for key, cfg in RESOURCES.items():
            r = process_country(row.geometry, datasets[key], cfg, stats, iso3)
            rec[key] = r
            share = r['validKm2'] / r['insideKm2'] if r['insideKm2'] else 0
            if share == 0:
                report['noCoverage'][key].append(iso3)
            elif share < 0.99:
                report['partialCoverage'][key].append({'iso3': iso3, 'name': row['name'], 'coveredShare': round(share, 3)})
        text = json.dumps(rec, separators=(',', ':'))
        (OUT / f'{iso3}.json').write_text(text)
        sizes += len(text)
    t_countries = time.time() - t0

    sites, n_plants = sample_plants(datasets)
    sites_text = json.dumps(sites, separators=(',', ':'))
    (OUT / 'plant-sites.json').write_text(sites_text)
    missing = {k: sum(1 for v in sites.values() if v[i] is None) for i, k in enumerate(['solar', 'wind'])}

    index = {
        'generated': time.strftime('%Y-%m-%d'),
        'resources': {
            k: {'file': cfg['path'].name, 'unit': cfg['unit'], 'source': cfg['source'],
                'nativeResolutionDeg': datasets[k].res[0], 'rasterSize': [datasets[k].width, datasets[k].height],
                'latitudeRange': [round(datasets[k].bounds.bottom, 2), round(datasets[k].bounds.top, 2)]}
            for k, cfg in RESOURCES.items()
        },
        'grid': {'displayMaxCells': DISPLAY_MAX, 'tableMaxCells': TABLE_MAX, 'bins': BINS, 'clusterGapDeg': CLUSTER_GAP_DEG},
        'countries': int(len(shapes)),
        'antimeridianSplit': sorted(set(SPLIT_REPORT)),
        'windNegativeCellsClippedToZero': stats['negative_cells'],
        'plantsSampled': n_plants,
        'plantsWithoutSiteValue': missing,
        'seconds': {'countries': round(t_countries, 1), 'plants': round(time.time() - t0 - t_countries, 1)},
        'outputBytes': {'countries': sizes, 'plantSites': len(sites_text)},
        **report,
    }
    (OUT / 'index.json').write_text(json.dumps(index, indent=1))
    print(json.dumps({k: v for k, v in index.items() if k not in ('partialCoverage',)}, indent=1))
    print('split at the antimeridian:', sorted(set(SPLIT_REPORT)))
    print('partial coverage:', {k: [c['iso3'] for c in v] for k, v in report['partialCoverage'].items()})


if __name__ == '__main__':
    main()
