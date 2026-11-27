/**
 * Country view: the power plants of the main country.
 *
 * Reads selection.main and shows:
 *   - a header with the country's totals,
 *   - the main map box (zoomable) plus one inset box per detached area
 *     (see parts.js); clicking an inset swaps it into the main box,
 *   - legends for both encodings (colour = fuel, area = capacity),
 *   - data-coverage notes, so the advisor knows what the map does NOT show.
 * Details-on-demand: hovering (or stepping with N/P) shows a plant's name,
 * fuel, capacity, commissioning year and owner. Missing values say "unknown";
 * nothing is ever estimated or filled in.
 */
import { useCallback, useMemo, useState } from 'react';
import { useData, usePlants } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { FUEL_BY_KEY } from '../../data/fuel.js';
import { formatInt, formatLonLat, formatMw, formatPct, plural } from '../../lib/format.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import PlantMap from './PlantMap.jsx';
import { FuelLegend, SizeLegend } from './Legends.jsx';
import { computeParts } from './parts.js';
import { makeRadius } from './encoding.js';
import './CountryView.css';

const FEW_PLANTS = 10;

export default function CountryView() {
  const { state } = useSelection();
  return (
    <section className="panel country-panel" aria-labelledby="country-title">
      {/* Keyed by country: zoom, focus and tooltip state reset on every new selection. */}
      {state.main ? <CountryDetail key={state.main} iso3={state.main} /> : <NoSelection />}
    </section>
  );
}

function NoSelection() {
  return (
    <div className="country-empty">
      <h2 id="country-title" className="panel-title">Country view</h2>
      <p>Select the country you are advising: click it on the globe or search for it by name or ISO code.</p>
      <p className="muted">Its power plants will appear here, coloured by fuel and sized by capacity.</p>
    </div>
  );
}

/** Areas are labelled by kind + coordinates: we have no reliable place names, and don't invent them. */
function partKind(part) {
  if (part.isMain) return 'Main area';
  return part.outsideOutline ? 'Outside the outline' : 'Detached area';
}
function partLabel(part) {
  return part.isMain ? partKind(part) : `${partKind(part)} · ${formatLonLat(part.center)}`;
}

function CountryDetail({ iso3 }) {
  const { countryById, featureById, globeFeatures, meta } = useData();
  const country = countryById.get(iso3);
  const feature = featureById.get(iso3) ?? null;
  const { status, plants } = usePlants(iso3);
  const [focusKey, setFocusKey] = useState(null);
  const [tip, setTip] = useState(null);
  const [announce, setAnnounce] = useState('');

  const radius = useMemo(() => makeRadius(meta.maxPlantMw), [meta.maxPlantMw]);
  const neighbours = useMemo(() => globeFeatures.filter((f) => f.id !== iso3), [globeFeatures, iso3]);
  const parts = useMemo(() => (status === 'ready' ? computeParts(feature, plants) : null), [status, feature, plants]);

  const boxes = parts?.main ? [parts.main, ...parts.insets] : [];
  const focused = boxes.find((b) => b.key === focusKey) ?? boxes[0];
  const others = boxes.filter((b) => b !== focused);

  const onHoverPlant = useCallback((plant, x, y) => setTip(plant ? { plant, x, y } : null), []);

  const yearShare = country.plants ? country.yearKnown / country.plants : 0;
  const ownerShare = country.plants ? country.ownerKnown / country.plants : 0;

  return (
    <>
      <header className="country-header">
        <div>
          <p className="eyebrow">Country being advised</p>
          <h2 id="country-title" className="country-name">
            {country.name}
            {!iso3.startsWith('_') && <span className="country-code">{iso3}</span>}
          </h2>
        </div>
        {country.plants > 0 && (
          <dl className="country-stats">
            <div><dt>Power plants</dt><dd>{formatInt(country.plants)}</dd></div>
            <div><dt>Total capacity</dt><dd>{formatMw(country.mw)}</dd></div>
          </dl>
        )}
      </header>

      {country.plants === 0 && (
        <p className="notice" role="status">
          No power plants are recorded for {country.name} in the Global Power Plant Database. That does not mean it has none:
          the database is incomplete for many smaller countries and territories.
        </p>
      )}
      {country.plants > 0 && country.plants < FEW_PLANTS && (
        <p className="notice" role="status">
          Only {plural(country.plants, 'plant')} recorded for {country.name}. The map is likely incomplete.
        </p>
      )}

      <div className="country-body">
        <div className="map-column">
          {status === 'loading' && <div className="map-placeholder">Loading plants…</div>}
          {status === 'error' && <div className="map-placeholder">Could not load plant data for {country.name}.</div>}
          {status === 'ready' && !focused && <div className="map-placeholder">No map geometry available for {country.name}.</div>}
          {status === 'ready' && focused && (
            <>
              <div className="map-box">
                <div className="map-box-caption">
                  <span>{partLabel(focused)}</span>
                  {!focused.isMain && (
                    <button type="button" className="link-button" onClick={() => setFocusKey(null)}>
                      ← Back to main area
                    </button>
                  )}
                </div>
                <PlantMap
                  part={focused}
                  countryFeature={feature}
                  neighbours={neighbours}
                  radius={radius}
                  interactive
                  ariaLabel={`Map of ${plural(focused.plants.length, 'power plant')} in ${country.name}, ${partLabel(focused)}. Arrow keys pan, plus and minus zoom, 0 resets, N and P step through plants from largest to smallest.`}
                  onHoverPlant={onHoverPlant}
                  onAnnounce={setAnnounce}
                />
                <p className="map-hint" aria-hidden="true">
                  Scroll to zoom · drag to pan · keyboard: arrows, + / −, 0 reset, N / P step through plants
                </p>
              </div>

              {others.length > 0 && (
                <div className="insets" role="group" aria-label="Other areas of this country">
                  <h3 className="insets-title">{focused.isMain ? 'Detached areas' : 'Other areas'}</h3>
                  <div className="insets-grid">
                    {others.map((part) => (
                      <div key={part.key} className="inset">
                        <PlantMap
                          part={part}
                          countryFeature={feature}
                          neighbours={neighbours}
                          radius={radius}
                          ariaLabel={`${partLabel(part)}: ${plural(part.plants.length, 'plant')}, ${formatMw(part.mw)}. Press Enter to show in the main map.`}
                          onHoverPlant={onHoverPlant}
                          onActivate={() => setFocusKey(part.isMain ? null : part.key)}
                        />
                        <p className="inset-caption">
                          <span className="inset-name">{partKind(part)}</span>
                          {!part.isMain && <span>{formatLonLat(part.center)}</span>}
                          <span>{plural(part.plants.length, 'plant')} · {formatMw(part.mw)}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                  {others.some((p) => p.outsideOutline) && (
                    <p className="legend-note">
                      “Outside the outline”: plants whose coordinates fall outside this country’s map shape: a territory
                      mapped separately (e.g. Puerto Rico for the USA) or a location error in the source data. Shown as recorded.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <aside className="legend-column" aria-label="Legend and data notes">
          <FuelLegend groups={country.groups} totalMw={country.mw} />
          <SizeLegend radius={radius} />
          <section className="coverage">
            <h3 className="legend-title">About the data</h3>
            <p>{meta.coverageNote} Absence of a plant here is not evidence that none exists.</p>
            {country.plants > 0 && (
              <p>
                Commissioning year known for {formatInt(country.yearKnown)} of {formatInt(country.plants)} plants ({formatPct(yearShare)}); owner
                known for {formatPct(ownerShare)}.
              </p>
            )}
            <p className="muted">
              Source: {meta.publisher}, {meta.dataset} v{meta.version} ({meta.license}).
            </p>
          </section>
        </aside>
      </div>

      <p className="sr-only" aria-live="polite">{announce}</p>
      {tip && <PlantTooltip plant={tip.plant} x={tip.x} y={tip.y} />}
    </>
  );
}

function PlantTooltip({ plant, x, y }) {
  const group = FUEL_BY_KEY.get(plant.group);
  return (
    <Tooltip x={x} y={y}>
      <div className="tooltip-title">{plant.name}</div>
      <TooltipRow label="Fuel">
        <span className="swatch" style={{ background: group.color }} />
        {group.label}
        {plant.fuel !== group.label && <span className="muted"> ({plant.fuel})</span>}
      </TooltipRow>
      <TooltipRow label="Capacity">{formatMw(plant.mw)}</TooltipRow>
      <TooltipRow label="Commissioned" muted={plant.year == null}>
        {plant.year == null ? 'unknown' : plant.yearWeighted ? `${plant.year} (avg. of units)` : plant.year}
      </TooltipRow>
      <TooltipRow label="Owner" muted={!plant.owner}>{plant.owner ?? 'unknown'}</TooltipRow>
    </Tooltip>
  );
}
