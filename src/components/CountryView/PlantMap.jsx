/**
 * PlantMap: one map box showing the plants of one part of a country.
 * Used for the main (zoomable) box and for each inset.
 *
 * Layers (bottom → top):
 *   SVG     neighbouring countries (faint context), then the country itself.
 *           Static geometry, so SVG gives crisp edges; it is only transformed
 *           (not re-projected) on zoom, with non-scaling strokes.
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
  { part, countryFeature, neighbours, radius, interactive = false, ariaLabel, onHoverPlant, onActivate, onAnnounce },
  ref,
) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const gRef = useRef(null);
  const { width, height } = useSize(wrapRef);
  const transformRef = useRef(d3.zoomIdentity);
  const hoverRef = useRef(null);
  const stepRef = useRef(-1);
  const zoomRef = useRef(null);
  const [zoomed, setZoomed] = useState(false); // shows the "Reset view" button
  const colors = useMemo(() => readTokens(['color-plant-stroke', 'color-accent']), []);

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
      highlight: hoverRef.current,
      strokeColor: colors['color-plant-stroke'],
      accent: colors['color-accent'],
    });
  }, [part.plants, projected, radius, width, height, colors]);

  // Canvas size (device-pixel aware for sharp circles on retina screens).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    draw();
  }, [width, height, draw]);

  // Zoom & pan (main box only). Reset whenever the projection changes.
  useEffect(() => {
    if (!interactive || !width) return undefined;
    const sel = d3.select(wrapRef.current);
    const zoom = d3
      .zoom()
      .scaleExtent(ZOOM_EXTENT)
      .translateExtent([[0, 0], [width, height]])
      .on('zoom', (event) => {
        transformRef.current = event.transform;
        d3.select(gRef.current).attr('transform', event.transform);
        draw();
      })
      .on('end', (event) => setZoomed(event.transform.k !== 1 || event.transform.x !== 0 || event.transform.y !== 0));
    zoomRef.current = zoom;
    sel.call(zoom).on('dblclick.zoom', null);
    sel.call(zoom.transform, d3.zoomIdentity);
    return () => sel.on('.zoom', null);
  }, [interactive, width, height, projection, draw]);

  const screenPos = (i) => {
    const t = transformRef.current;
    const rect = wrapRef.current.getBoundingClientRect();
    return [rect.left + t.x + t.k * projected.x[i], rect.top + t.y + t.k * projected.y[i]];
  };

  function setHover(i, clientX, clientY) {
    if (hoverRef.current !== i) {
      hoverRef.current = i;
      draw();
    }
    onHoverPlant?.(i == null ? null : part.plants[i], clientX, clientY);
  }

  function onPointerMove(e) {
    if (!projected || e.buttons) return; // no tooltips while panning
    const rect = wrapRef.current.getBoundingClientRect();
    const i = plantAt({ plants: part.plants, projected, transform: transformRef.current, radius }, [e.clientX - rect.left, e.clientY - rect.top]);
    setHover(i, e.clientX, e.clientY);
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
      if (!n) return;
      stepRef.current = (stepRef.current + dir + n) % n;
      const i = stepRef.current;
      // Bring the plant into view if it is off-screen.
      const t = transformRef.current;
      const sx = t.x + t.k * projected.x[i];
      const sy = t.y + t.k * projected.y[i];
      if (sx < 0 || sx > width || sy < 0 || sy > height) sel.call(zoom.translateTo, projected.x[i], projected.y[i]);
      const [cx, cy] = screenPos(i);
      setHover(i, cx, cy);
      const p = part.plants[i];
      onAnnounce?.(`Plant ${i + 1} of ${n} by size: ${p.name}, ${p.fuel}, ${Math.round(p.mw)} megawatts.`);
    };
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
      Escape: () => setHover(null),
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
    : { role: 'button', 'aria-label': ariaLabel, tabIndex: 0, onClick: onActivate };

  return (
    <div
      ref={wrapRef}
      className={interactive ? 'plant-map is-interactive' : 'plant-map is-inset'}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHover(null)}
      onKeyDown={onKeyDown}
      onBlur={() => setHover(null)}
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
      <canvas ref={canvasRef} className="plant-map-canvas" aria-hidden="true" />
      {interactive && zoomed && (
        <button
          type="button"
          className="map-reset"
          onClick={() => d3.select(wrapRef.current).call(zoomRef.current.transform, d3.zoomIdentity)}
          onPointerDown={(e) => e.stopPropagation()} // don't start a pan
        >
          Reset view
        </button>
      )}
    </div>
  );
});

export default memo(PlantMap);
