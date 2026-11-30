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
 * PROJECTION: azimuthal equal-area centred on the part, fitted to its
 * polygons AND its plants with projection.fitExtent. Equal-area keeps plant
 * density truthful (no inflated high latitudes as in Web Mercator), and centring
 * keeps distortion low for any country, whatever its size or location.
 */
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import * as d3 from 'd3';
import { useSize } from '../../hooks/useSize.js';
import { readTokens } from '../../design/tokens.js';
import { R_MAX, fuelColor } from './encoding.js';
import { drawPlants, plantAt, projectPlants } from './plantLayer.js';
import { codeToValue, decodeResource, drawLayer, paint, sampleScreen } from './resourceLayer.js';

const ZOOM_EXTENT = [1, 64];

function fitProjection(part, width, height, pad) {
  const projection = d3.geoAzimuthalEqualArea().rotate([-part.center[0], -part.center[1]]).clipAngle(90).precision(0.4);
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
    resource = null, // { record, ramp, classOf, inUse?, format } or null (only used on the interactive map)
    onHoverPlant, onClickPlant, onActivate, onAnnounce,
  },
  ref,
) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const gRef = useRef(null);
  const outlineRef = useRef(null);
  const rasterRef = useRef(null);
  const sampleRef = useRef(null);
  const offRef = useRef(null);
  const [tiles, setTiles] = useState(null);
  const [readout, setReadout] = useState(null);
  const { width, height } = useSize(wrapRef);
  const transformRef = useRef(d3.zoomIdentity);
  const stepRef = useRef(-1);
  const zoomRef = useRef(null);
  const [zoomed, setZoomed] = useState(false); // shows the "Reset view" button
  const colors = useMemo(() => {
    const t = readTokens(['color-plant-stroke', 'color-accent', 'color-ink', 'color-halo', 'color-hatch']);
    return { stroke: t['color-plant-stroke'], accent: t['color-accent'], ink: t['color-ink'], halo: t['color-halo'], hatch: t['color-hatch'] };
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
    () => (width && height ? fitProjection(part, width, height, interactive ? R_MAX * 0.6 + 8 : 8) : null),
    [part, width, height, interactive],
  );

  const paths = useMemo(() => {
    if (!projection) return null;
    const path = d3.geoPath(projection);
    return {
      neighbours: path({ type: 'FeatureCollection', features: neighbours }),
      country: countryFeature ? path(countryFeature) : null,
    };
  }, [projection, neighbours, countryFeature]);

  const projected = useMemo(() => (projection ? projectPlants(part.plants, projection) : null), [projection, part.plants]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !projected || !width) return;
    drawPlants(canvas.getContext('2d'), {
      plants: part.plants,
      projected,
      transform: transformRef.current,
      radius,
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
  }, [part.plants, projected, radius, width, height, colors, visible, brushed, basket, hovered, labels]);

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
      ? paint(sampleRef.current, record, { ramp: resource.ramp, classOf: resource.classOf, noData: colors.hatch, accent: colors.accent, inUse: resource.inUse })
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
  useEffect(() => repaintRef.current(), [resource?.classOf, resource?.inUse, resource?.ramp]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Zoom & pan (main box only). Reset ONLY when the map itself changes:
  // another country or area (projection) or a new box size.
  useEffect(() => {
    if (!interactive || !width) return undefined;
    const sel = d3.select(wrapRef.current);
    const zoom = d3
      .zoom()
      .scaleExtent(ZOOM_EXTENT)
      .clickDistance(4) // a click with a tiny jitter still toggles the basket instead of counting as a pan
      .translateExtent([[0, 0], [width, height]])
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
  }, [interactive, width, height, projection]);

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
    return plantAt({ plants: part.plants, projected, transform: transformRef.current, radius, visible }, [e.clientX - rect.left, e.clientY - rect.top]);
  }

  function onPointerMove(e) {
    if (!projected || e.buttons) return; // no tooltips while panning
    setHover(hitTest(e), e.clientX, e.clientY);
    if (record && interactive) {
      const rect = wrapRef.current.getBoundingClientRect();
      setReadout(readValue(e.clientX - rect.left, e.clientY - rect.top));
    }
  }

  function onClick(e) {
    if (!interactive) return onActivate?.();
    if (!projected) return;
    const i = hitTest(e);
    if (i != null) onClickPlant?.(part.plants[i]);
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
      }}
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
            {paths.country && <path d={paths.country} className="map-country" vectorEffect="non-scaling-stroke" />}
          </g>
        </svg>
      )}
      <canvas ref={rasterRef} className="plant-map-canvas" aria-hidden="true" />
      {paths?.country && (
        <svg width={width} height={height} aria-hidden="true" className="plant-map-base">
          <g ref={outlineRef}>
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
          Reset view
        </button>
      )}
    </div>
  );
});

export default memo(PlantMap);
