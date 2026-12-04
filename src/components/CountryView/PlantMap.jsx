/**
 * PlantMap: one map box showing the plants of one part of a country.
 * Used for the main (zoomable) box and for each inset.
 *
 * Layers (bottom → top):
 *   SVG     neighbouring countries (faint context), then the country itself.
 *           Static geometry, so SVG gives crisp edges; it is only transformed
 *           (not re-projected) on zoom, with non-scaling strokes.
 *   canvas  optional solar / wind resource background (resourceLayer.js)
 *   SVG     the country outline again, so it stays visible over the background
 *   canvas  the plants (see plantLayer.js for why canvas).
 *
 * COUNTRIES (main box, D67): the map replaces the separate globe. It zooms out
 * to the whole world; hovering another country shows its name, click advises
 * it, shift-click adds or removes it from the comparison (dashed accent
 * outline, as on the globe). Plants always take precedence over countries.
 * "Recentre" returns to the advised country.
 *
 * PROJECTION: azimuthal equal-area centred on the part, fitted to its
 * polygons AND its plants with projection.fitExtent. Equal-area keeps plant
 * density truthful (no inflated high latitudes as in Web Mercator), and centring
 * keeps distortion low for any country, whatever its size or location.
 */
import { memo, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import * as d3 from 'd3';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { R_MAX, fuelColor } from './encoding.js';
import { drawPlants, drawProposals, plantAt, projectPlants } from './plantLayer.js';
import { techColor } from '../../data/plan.js';
import { areaCutoff, codeToValue, decodeResource, drawLayer, paint, sampleScreen } from './resourceLayer.js';

const MAX_ZOOM = 64;

/** Zoomed out beyond the country view (k < 1), circles shrink with √k so the plants don't cover the neighbours. */
function zoomedRadius(radius, k) {
  if (k >= 1) return radius;
  const s = Math.max(0.2, Math.sqrt(k));
  return Object.assign((mw) => radius(mw) * s, radius);
}

function fitProjection(part, width, height, pad, world) {
  // The main box shows the whole sphere when zoomed out (to pick comparison countries); insets only the near hemisphere.
  const projection = d3.geoAzimuthalEqualArea().rotate([-part.center[0], -part.center[1]]).clipAngle(world ? 179.9 : 90).precision(0.4);
  const features = part.polygons.map((geometry) => ({ type: 'Feature', geometry }));
  if (part.plants.length) {
    features.push({ type: 'Feature', geometry: { type: 'MultiPoint', coordinates: part.plants.map((p) => [p.lon, p.lat]) } });
  }
  projection.fitExtent([[pad, pad], [width - pad, height - pad]], { type: 'FeatureCollection', features });
  // A single plant or a tiny island would otherwise zoom in to street level;
  // cap so a box always spans at least ~250 km of context.
  const maxScale = Math.min(width, height) * 25;
  if (!Number.isFinite(projection.scale()) || projection.scale() > maxScale) {
    projection.scale(maxScale).translate([width / 2, height / 2]);
  }
  return projection;
}

const PlantMap = forwardRef(function PlantMap(
  {
    part, countryFeature, neighbours, radius, interactive = false, ariaLabel,
    hiddenFuels, basketIds, hoveredId, brushedIds, labels = false,
    resource = null, // { record, ramp, classOf, potShare, newShare, format } or null (only used on the interactive map)
    rivers = null,
    onHoverPlant, onClickPlant, onActivate, onAnnounce,
    comparison = [], hoveredCountry = null, onHoverCountry, onClickCountry, recentreLabel = 'Recentre',
    proposals = [], placing = false, preview = null, onPlace, // planning (D69): proposed plants and site placement
  },
  ref,
) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const gRef = useRef(null);
  const outlineRef = useRef(null);
  const riverClipId = useId();
  const rasterRef = useRef(null);
  const sampleRef = useRef(null);
  const offRef = useRef(null);
  const [tiles, setTiles] = useState(null);
  const [readout, setReadout] = useState(null);
  const { width, height } = useSize(wrapRef);
  const transformRef = useRef(d3.zoomIdentity);
  const stepRef = useRef(-1);
  const zoomRef = useRef(null);
  const [zoomed, setZoomed] = useState(false); // shows the "Recentre" button
  const [overCountry, setOverCountry] = useState(false); // pointer cursor over a clickable country
  const colors = useMemo(() => {
    const t = readTokens(['color-plant-stroke', 'color-accent', 'color-ink', 'color-halo', 'color-hatch', 'color-warning']);
    return { stroke: t['color-plant-stroke'], accent: t['color-accent'], ink: t['color-ink'], halo: t['color-halo'], hatch: t['color-hatch'], warning: t['color-warning'] };
  }, []);

  // Shared state (ids) → per-part index structures for the canvas renderer.
  const indexById = useMemo(() => new Map(part.plants.map((p, i) => [p.id, i])), [part.plants]);
  const visible = useMemo(() => {
    const hidden = new Set(hiddenFuels);
    return Uint8Array.from(part.plants, (p) => (hidden.has(p.group) ? 0 : 1));
  }, [part.plants, hiddenFuels]);
  const brushed = useMemo(() => (brushedIds ? Uint8Array.from(part.plants, (p) => (brushedIds.has(p.id) ? 1 : 0)) : null), [part.plants, brushedIds]);
  const basket = useMemo(() => new Set([...basketIds].map((id) => indexById.get(id)).filter((i) => i != null)), [basketIds, indexById]);
  const hovered = hoveredId != null ? indexById.get(hoveredId) ?? null : null;

  const projection = useMemo(
    () => (width && height ? fitProjection(part, width, height, interactive ? R_MAX * 0.6 + 8 : 8, interactive) : null),
    [part, width, height, interactive],
  );

  const paths = useMemo(() => {
    if (!projection) return null;
    const path = d3.geoPath(projection);
    return {
      neighbours: path({ type: 'FeatureCollection', features: neighbours }),
      byId: interactive ? new Map(neighbours.map((f) => [f.id, path(f)])) : null,
      country: countryFeature ? path(countryFeature) : null,
      sphere: path.bounds({ type: 'Sphere' }),
    };
  }, [projection, neighbours, countryFeature, interactive]);
  const riverPaths = useMemo(() => {
    if (!projection || !rivers) return null;
    const path = d3.geoPath(projection);
    return rivers.map((group) => path(group));
  }, [projection, rivers]);

  // Country hit test: lon/lat bounding boxes first, then the exact polygon test.
  const countryIndex = useMemo(
    () => (interactive ? neighbours.map((f) => ({ id: f.id, feature: f, box: d3.geoBounds(f) })) : []),
    [neighbours, interactive],
  );
  function countryAt(mx, my) {
    if (!projection || !countryIndex.length) return null;
    const ll = projection.invert(transformRef.current.invert([mx, my]));
    if (!ll || !Number.isFinite(ll[0])) return null;
    const [lon, lat] = ll;
    for (const c of countryIndex) {
      const [[w, s], [e, n]] = c.box;
      if (lat < s || lat > n) continue;
      if (w <= e ? lon < w || lon > e : lon < w && lon > e) continue; // box crossing the antimeridian
      if (d3.geoContains(c.feature, ll)) return c.id;
    }
    return null;
  }

  const projected = useMemo(() => (projection ? projectPlants(part.plants, projection) : null), [projection, part.plants]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !projected || !width) return;
    drawPlants(canvas.getContext('2d'), {
      plants: part.plants,
      projected,
      transform: transformRef.current,
      radius: zoomedRadius(radius, transformRef.current.k),
      color: fuelColor,
      width,
      height,
      dpr: window.devicePixelRatio || 1,
      visible,
      brushed,
      basket,
      hovered,
      colors,
      labels,
    });
    if (interactive && (proposals.length || preview)) {
      drawProposals(canvas.getContext('2d'), { proposals, preview, projection, transform: transformRef.current, colorOf: techColor, colors, dpr: window.devicePixelRatio || 1 });
    }
  }, [part.plants, projected, radius, width, height, colors, visible, brushed, basket, hovered, labels, interactive, proposals, preview, projection]);

  // Canvas size (device-pixel aware for sharp circles on retina screens).
  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    for (const canvas of [canvasRef.current, rasterRef.current]) {
      if (!canvas || !width) continue;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    draw();
    drawRasterRef.current();
  }, [width, height, draw]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- resource background -------------------------------------------------
  const record = resource?.record ?? null;
  useEffect(() => {
    let cancelled = false;
    setTiles(null);
    if (record) decodeResource(record).then((t) => !cancelled && setTiles(t));
    return () => {
      cancelled = true;
    };
  }, [record]);

  const drawRasterRef = useRef(() => {});
  drawRasterRef.current = () => {
    const c = rasterRef.current;
    if (!c || !width) return;
    drawLayer(c.getContext('2d'), record && offRef.current, sampleRef.current, transformRef.current, width, height, window.devicePixelRatio || 1);
  };
  const repaintRef = useRef(() => {});
  repaintRef.current = () => {
    offRef.current = record && sampleRef.current
      ? paint(sampleRef.current, record, {
        ramp: resource.ramp, classOf: resource.classOf, noData: colors.hatch, accent: colors.accent,
        cuts: { pot: areaCutoff(tiles, resource.potShare), nw: areaCutoff(tiles, resource.newShare) },
      })
      : null;
    drawRasterRef.current();
  };
  const resampleRef = useRef(() => {});
  resampleRef.current = () => {
    sampleRef.current = tiles && projection && width ? sampleScreen(tiles, projection, transformRef.current, width, height) : null;
    repaintRef.current();
  };
  // New tiles / projection / size → sample again; new colours or in-use threshold → repaint only.
  useEffect(() => resampleRef.current(), [tiles, projection, width, height]);
  useEffect(() => repaintRef.current(), [resource?.classOf, resource?.potShare, resource?.newShare, resource?.ramp]); // eslint-disable-line react-hooks/exhaustive-deps

  function readValue(mx, my) {
    const smp = sampleRef.current;
    if (!record || !smp) return null;
    // Map the pointer into the sampled grid (which was sampled at smp.transform).
    const [bx, by] = transformRef.current.invert([mx, my]);
    const [sx, sy] = smp.transform.apply([bx, by]);
    const c = Math.floor(sx / smp.step);
    const r = Math.floor(sy / smp.step);
    if (c < 0 || r < 0 || c >= smp.cols || r >= smp.rows) return null;
    const code = smp.codes[r * smp.cols + c];
    if (!code) return null;
    return code === 1 ? { noData: true } : { value: codeToValue(code, record) };
  }

  // The zoom handler always calls the LATEST draw through a ref. Before, `draw`
  // was a dependency of the zoom effect; it changes on every hover and basket
  // click, so the effect re-ran and reset the zoom to the full view, making it
  // impossible to click a plant while zoomed in.
  const drawRef = useRef(draw);
  drawRef.current = draw;
  // Tooltips describe what is under the pointer; a zoom or pan moves the map under it, so clear them.
  const clearHoverRef = useRef(() => {});
  clearHoverRef.current = () => {
    onHoverPlant?.(null);
    onHoverCountry?.(null);
  };

  // Zoom & pan (main box only). Reset ONLY when the map itself changes:
  // another country or area (projection) or a new box size.
  useEffect(() => {
    if (!interactive || !width) return undefined;
    const sel = d3.select(wrapRef.current);
    // Zoom out as far as the whole sphere (to reach comparison countries), in as far as MAX_ZOOM.
    const [[x0, y0], [x1, y1]] = paths?.sphere ?? [[0, 0], [width, height]];
    const kMin = Math.min(1, 0.92 * Math.min(width / (x1 - x0), height / (y1 - y0)));
    const zoom = d3
      .zoom()
      .scaleExtent([kMin, MAX_ZOOM])
      .clickDistance(4) // a click with a tiny jitter still toggles the basket instead of counting as a pan
      .translateExtent([[Math.min(0, x0), Math.min(0, y0)], [Math.max(width, x1), Math.max(height, y1)]])
      .on('start', () => clearHoverRef.current())
      .on('zoom', (event) => {
        transformRef.current = event.transform;
        d3.select(gRef.current).attr('transform', event.transform);
        d3.select(outlineRef.current).attr('transform', event.transform);
        drawRef.current();
        drawRasterRef.current(); // stretch the existing layer while zooming…
      })
      .on('end', (event) => {
        setZoomed(event.transform.k !== 1 || event.transform.x !== 0 || event.transform.y !== 0);
        resampleRef.current(); // …and re-sample it sharply when the gesture ends
      });
    zoomRef.current = zoom;
    sel.call(zoom).on('dblclick.zoom', null);
    sel.call(zoom.transform, d3.zoomIdentity);
    return () => sel.on('.zoom', null);
  }, [interactive, width, height, projection]); // eslint-disable-line react-hooks/exhaustive-deps

  const screenPos = (i) => {
    const t = transformRef.current;
    const rect = wrapRef.current.getBoundingClientRect();
    return [rect.left + t.x + t.k * projected.x[i], rect.top + t.y + t.k * projected.y[i]];
  };

  function setHover(i, clientX, clientY) {
    onHoverPlant?.(i == null ? null : part.plants[i], clientX, clientY);
  }

  function hitTest(e) {
    const rect = wrapRef.current.getBoundingClientRect();
    return plantAt({ plants: part.plants, projected, transform: transformRef.current, radius: zoomedRadius(radius, transformRef.current.k), visible }, [e.clientX - rect.left, e.clientY - rect.top]);
  }

  function onPointerMove(e) {
    if (!projected || e.buttons) return; // no tooltips while panning
    if (placing) return; // placing a proposal: the map is a site picker
    const i = hitTest(e);
    setHover(i, e.clientX, e.clientY);
    if (interactive && onHoverCountry) {
      const rect = wrapRef.current.getBoundingClientRect();
      const id = i == null ? countryAt(e.clientX - rect.left, e.clientY - rect.top) : null;
      setOverCountry(id != null);
      onHoverCountry(id, e.clientX, e.clientY);
    }
    if (record && interactive) {
      const rect = wrapRef.current.getBoundingClientRect();
      setReadout(readValue(e.clientX - rect.left, e.clientY - rect.top));
    }
  }

  function onClick(e) {
    if (!interactive) return onActivate?.();
    if (!projected) return;
    if (placing) {
      const rect = wrapRef.current.getBoundingClientRect();
      const ll = projection.invert(transformRef.current.invert([e.clientX - rect.left, e.clientY - rect.top]));
      if (ll && Number.isFinite(ll[0])) onPlace?.(ll);
      return;
    }
    const i = hitTest(e);
    if (i != null) return onClickPlant?.(part.plants[i]);
    if (!onClickCountry) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const id = countryAt(e.clientX - rect.left, e.clientY - rect.top);
    if (id != null) onClickCountry(id, e.shiftKey);
  }

  function onKeyDown(e) {
    if (!interactive) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate?.();
      }
      return;
    }
    const sel = d3.select(wrapRef.current);
    const zoom = zoomRef.current;
    const pan = 60 / transformRef.current.k;
    const n = part.plants.length;
    const step = (dir) => {
      if (!n || !visible.some(Boolean)) return;
      let i = stepRef.current;
      do i = (i + dir + n) % n; while (!visible[i]); // skip plants hidden by the fuel filter
      stepRef.current = i;
      // Bring the plant into view if it is off-screen.
      const t = transformRef.current;
      const sx = t.x + t.k * projected.x[i];
      const sy = t.y + t.k * projected.y[i];
      if (sx < 0 || sx > width || sy < 0 || sy > height) sel.call(zoom.translateTo, projected.x[i], projected.y[i]);
      const [cx, cy] = screenPos(i);
      setHover(i, cx, cy);
      const p = part.plants[i];
      onAnnounce?.(`Plant ${i + 1} of ${n} by size: ${p.name}, ${p.fuel}, ${Math.round(p.mw)} megawatts${basketIds.has(p.id) ? ', in the phase-out basket' : ''}. Enter adds or removes it from the basket.`);
    };
    const current = stepRef.current >= 0 ? part.plants[stepRef.current] : hovered != null ? part.plants[hovered] : null;
    const keys = {
      ArrowLeft: () => sel.call(zoom.translateBy, pan, 0),
      ArrowRight: () => sel.call(zoom.translateBy, -pan, 0),
      ArrowUp: () => sel.call(zoom.translateBy, 0, pan),
      ArrowDown: () => sel.call(zoom.translateBy, 0, -pan),
      '+': () => sel.call(zoom.scaleBy, 1.5),
      '=': () => sel.call(zoom.scaleBy, 1.5),
      '-': () => sel.call(zoom.scaleBy, 1 / 1.5),
      0: () => sel.call(zoom.transform, d3.zoomIdentity),
      n: () => step(1),
      p: () => step(-1),
      Enter: () => current && onClickPlant?.(current),
      ' ': () => current && onClickPlant?.(current),
      Escape: () => {
        stepRef.current = -1;
        setHover(null);
      },
    };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    fn();
  }

  useImperativeHandle(ref, () => ({
    resetZoom: () => zoomRef.current && d3.select(wrapRef.current).call(zoomRef.current.transform, d3.zoomIdentity),
  }));

  const a11y = interactive
    ? { role: 'application', 'aria-roledescription': 'map', 'aria-label': ariaLabel, tabIndex: 0 }
    : { role: 'button', 'aria-label': ariaLabel, tabIndex: 0 };

  return (
    <div
      ref={wrapRef}
      className={interactive ? 'plant-map is-interactive' : 'plant-map is-inset'}
      onPointerMove={onPointerMove}
      onClick={onClick}
      onPointerLeave={() => {
        setHover(null);
        setReadout(null);
        setOverCountry(false);
        onHoverCountry?.(null);
      }}
      style={placing ? { cursor: 'crosshair' } : overCountry ? { cursor: 'pointer' } : undefined}
      onKeyDown={onKeyDown}
      onBlur={() => {
        stepRef.current = -1;
        setHover(null);
      }}
      {...a11y}
    >
      {paths && (
        <svg width={width} height={height} aria-hidden="true" className="plant-map-base">
          <g ref={gRef}>
            <path d={paths.neighbours} className="map-neighbours" vectorEffect="non-scaling-stroke" />
            {paths.byId && hoveredCountry && paths.byId.has(hoveredCountry) && !comparison.includes(hoveredCountry) && (
              <path d={paths.byId.get(hoveredCountry)} className="map-neighbour-hover" vectorEffect="non-scaling-stroke" />
            )}
            {paths.byId && comparison.filter((id) => paths.byId.has(id)).map((id) => (
              <path key={id} d={paths.byId.get(id)} className={id === hoveredCountry ? 'map-compare is-hovered' : 'map-compare'} vectorEffect="non-scaling-stroke" />
            ))}
            {paths.country && <path d={paths.country} className="map-country" vectorEffect="non-scaling-stroke" />}
          </g>
        </svg>
      )}
      <canvas ref={rasterRef} className="plant-map-canvas" aria-hidden="true" />
      {paths?.country && (
        <svg width={width} height={height} aria-hidden="true" className="plant-map-base">
          <defs><clipPath id={riverClipId}><path d={paths.country} /></clipPath></defs>
          <g ref={outlineRef}>
            {riverPaths && <g clipPath={`url(#${riverClipId})`}>
              {riverPaths.map((d, level) => d && (
                <path key={level} d={d} className={`map-river map-river-${level}`} vectorEffect="non-scaling-stroke" />
              ))}
            </g>}
            <path d={paths.country} className="map-country-outline" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      )}
      <canvas ref={canvasRef} className="plant-map-canvas" aria-hidden="true" />
      {record && interactive && readout && (
        <div className="resource-readout" aria-hidden="true">
          {readout.noData ? 'No resource data here' : resource.format(readout.value)}
        </div>
      )}
      {interactive && zoomed && (
        <button
          type="button"
          className="map-reset"
          onClick={(e) => {
            e.stopPropagation(); // not a click on the map (would toggle a plant under the button)
            d3.select(wrapRef.current).call(zoomRef.current.transform, d3.zoomIdentity);
          }}
          onPointerDown={(e) => e.stopPropagation()} // don't start a pan
        >
          {recentreLabel}
        </button>
      )}
    </div>
  );
});

export default memo(PlantMap);
