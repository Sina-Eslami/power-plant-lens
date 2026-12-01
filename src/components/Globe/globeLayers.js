import { geoDistance, geoPath, zoomIdentity } from 'd3';
import { readTokens } from '../../design/tokens.js';
import { fuelColor } from '../CountryView/encoding.js';
import { drawPlants, drawProposals, plantAt, projectPlants } from '../CountryView/plantLayer.js';
import { areaCutoff, codeToValue, decodeResource, paint, sampleScreen } from '../CountryView/resourceLayer.js';
import { techColor } from '../../data/plan.js';

const RIVER_STYLES = [['#659fc0', 0.75], ['#267caa', 1.25], ['#155677', 2]];
const DRAW_FIELDS = ['plants', 'visible', 'brushed', 'basket', 'hovered', 'radius', 'proposals', 'preview', 'resource', 'rivers', 'countryFeature'];
const globeContains = (projection, [x, y]) => {
  const [cx, cy] = projection.translate();
  return Math.hypot(x - cx, y - cy) <= projection.scale();
};

/** Project the existing plant and resource layers through the globe's live camera. */
export function createGlobeLayers(redraw) {
  const keys = ['stroke', 'accent', 'ink', 'halo', 'hatch', 'warning'];
  const tokens = readTokens(['color-plant-stroke', ...keys.slice(1).map((key) => `color-${key}`)]);
  const colors = Object.fromEntries(keys.map((key) => [key, tokens[key === 'stroke' ? 'color-plant-stroke' : `color-${key}`]]));
  let layer = null;
  let frame = null;
  let camera = '';
  let projected = null;
  let tiles = null;
  let sample = null;
  let background = null;
  let timer;
  let stepped = null;

  function invalidateBackground() {
    clearTimeout(timer);
    timer = undefined;
    background = sample = null;
  }

  function prepareBackground() {
    timer = undefined;
    if (!layer || !frame) return;
    const { projection, width, height } = frame;
    const { resource, rivers, countryFeature } = layer;
    if (resource && tiles) {
      const visibleProjection = { invert: (point) => globeContains(projection, point) ? projection.invert(point) : null };
      sample = sampleScreen(tiles, visibleProjection, zoomIdentity, width, height, 3);
      background = paint(sample, resource.record, {
        ramp: resource.ramp, classOf: resource.classOf, noData: colors.hatch, accent: colors.accent,
        cuts: { pot: areaCutoff(tiles, resource.potShare), nw: areaCutoff(tiles, resource.newShare) },
      });
    } else if (rivers && countryFeature) {
      background = document.createElement('canvas');
      background.width = width;
      background.height = height;
      const ctx = background.getContext('2d');
      const path = geoPath(projection, ctx);
      ctx.beginPath();
      path(countryFeature);
      ctx.clip();
      ctx.lineCap = 'round';
      rivers.forEach((group, i) => {
        ctx.beginPath();
        path(group);
        [ctx.strokeStyle, ctx.lineWidth] = RIVER_STYLES[i];
        ctx.stroke();
      });
    }
    if (background) redraw();
  }

  return {
    setLayer(next) {
      const previous = layer;
      layer = next;
      if (previous?.plants !== next?.plants) projected = stepped = null;
      if (previous?.resource !== next?.resource || previous?.rivers !== next?.rivers ||
          previous?.countryFeature !== next?.countryFeature) invalidateBackground();
      if (previous?.resource?.record !== next?.resource?.record) {
        tiles = null;
        const record = next?.resource?.record;
        if (record) decodeResource(record).then((decoded) => {
          if (layer?.resource?.record !== record) return;
          tiles = decoded;
          invalidateBackground();
          redraw();
        }).catch(() => {});
      }
      if (DRAW_FIELDS.some((key) => previous?.[key] !== next?.[key])) redraw();
    },
    draw(nextFrame) {
      frame = nextFrame;
      if (!layer) return;
      const { ctx, projection, width, height, dpr } = frame;
      const nextCamera = [width, height, projection.scale(), ...projection.rotate()].join(',');
      if (camera !== nextCamera) {
        camera = nextCamera;
        projected = null;
        invalidateBackground();
      }
      if (background) {
        ctx.drawImage(background, 0, 0, sample ? sample.cols * sample.step : width, sample ? sample.rows * sample.step : height);
      } else if (timer == null && (layer.rivers || tiles)) {
        timer = setTimeout(prepareBackground, 90);
      }
      const [lon, lat] = projection.rotate();
      const projectVisible = (point) => geoDistance(point, [-lon, -lat]) <= Math.PI / 2 ? projection(point) : null;
      projected ??= projectPlants(layer.plants, projectVisible);
      drawPlants(ctx, {
        ...layer, projected, transform: zoomIdentity, color: fuelColor, width, height, dpr, colors, clear: false,
      });
      if (layer.proposals?.length || layer.preview) {
        drawProposals(ctx, { ...layer, projection: projectVisible, transform: zoomIdentity, colorOf: techColor, colors, dpr });
      }
    },
    plantAt(point) {
      if (!layer || !projected || !point) return null;
      const index = plantAt({ ...layer, projected, transform: zoomIdentity }, point);
      return index == null ? null : layer.plants[index];
    },
    stepPlant(direction) {
      if (!layer || !projected) return null;
      const { plants, visible } = layer;
      const start = stepped ?? (direction > 0 ? -1 : 0);
      for (let offset = 1; offset <= plants.length; offset++) {
        const index = (start + direction * offset + plants.length) % plants.length;
        const [x, y] = [projected.x[index], projected.y[index]];
        if (visible[index] && x >= 0 && x <= frame.width && y >= 0 && y <= frame.height) {
          stepped = index;
          return { plant: plants[index], x, y };
        }
      }
      return null;
    },
    clearStep() { stepped = null; },
    locationAt(point) {
      return frame && globeContains(frame.projection, point) ? frame.projection.invert(point) : null;
    },
    resourceAt(point) {
      if (!point || !sample || !layer?.resource) return null;
      const [col, row] = point.map((value) => Math.floor(value / sample.step));
      if (col < 0 || col >= sample.cols || row < 0 || row >= sample.rows) return null;
      const code = sample.codes[row * sample.cols + col];
      if (code === 1) return 'No resource data here';
      return code ? layer.resource.format(codeToValue(code, layer.resource.record)) : null;
    },
    destroy() {
      invalidateBackground();
      layer = frame = projected = tiles = null;
    },
  };
}
