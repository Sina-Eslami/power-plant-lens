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
 * fuel, capacity, commissioning year, owner, 2017 generation with a
 * Reported/Estimated badge, and capacity factor with a warning badge when it
 * is outside [0, 1]. Missing values say "unknown"; nothing is filled in.
 *
 * Filters (T3 co-location): layer toggles Fossil / Renewables / All and
 * click-to-filter legend rows both write the shared `hiddenFuels`, so they can
 * never disagree, and later plant views filter identically.
 * Clicking a plant (or Enter on a stepped plant) toggles it in the shared
 * phase-out basket (T2).
 */
import { useCallback, useMemo, useState } from 'react';
import { owidValue, useData, usePlants } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { FUEL_BY_KEY, FUEL_GROUPS } from '../../data/fuel.js';
import { capacityFactor, generation2017, plantAge, REFERENCE_YEAR } from '../../data/derive.js';
import { formatInt, formatLonLat, formatMw, formatPct, formatTwh, plural } from '../../lib/format.js';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import PlantMap from './PlantMap.jsx';
import { AgeLegend, FuelLegend, SizeLegend } from './Legends.jsx';
import { computeParts } from './parts.js';
import { makeRadius } from './encoding.js';
import { sum as d3sum } from 'd3';
import './CountryView.css';

const FEW_PLANTS = 10;

/** Layer presets = sets of hidden fuel groups (the same state the legend toggles). */
const keysWhere = (pred) => FUEL_GROUPS.filter(pred).map((g) => g.key);
const LAYERS = [
  { key: 'all', label: 'Fossil + renewables', hidden: [] },
  { key: 'fossil', label: 'Fossil only', hidden: keysWhere((g) => g.kind !== 'fossil') },
  { key: 'renewable', label: 'Renewables only', hidden: keysWhere((g) => g.kind !== 'renewable') },
];
const sameSet = (a, b) => a.length === b.length && a.every((k) => b.includes(k));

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
  const { countryById, featureById, globeFeatures, meta, fossilShare } = useData();
  const { state, actions } = useSelection();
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

  const onHoverPlant = useCallback(
    (plant, x, y) => {
      setTip(plant ? { plant, x, y } : null);
      actions.setHoveredPlant(plant ? plant.id : null);
    },
    [actions],
  );
  const basketIds = useMemo(() => new Set(state.basket.map((b) => b.id)), [state.basket]);
  const brushedIds = useMemo(() => (state.brushed ? new Set(state.brushed) : null), [state.brushed]);
  const onClickPlant = useCallback(
    (plant) => {
      const removing = basketIds.has(plant.id);
      actions.toggleBasket(plant.id, iso3);
      setAnnounce(`${plant.name} ${removing ? 'removed from' : 'added to'} the phase-out basket.`);
    },
    [actions, basketIds, iso3],
  );
  const inBasket = useMemo(() => plants.filter((p) => basketIds.has(p.id)), [plants, basketIds]);
  const basketElsewhere = state.basket.filter((b) => b.iso3 !== iso3).length;
  const activeLayer = LAYERS.find((l) => sameSet(l.hidden, state.hiddenFuels));
  const share2017 = owidValue(fossilShare.values[iso3], fossilShare.years, REFERENCE_YEAR);
  const mapProps = { countryFeature: feature, neighbours, radius, hiddenFuels: state.hiddenFuels, basketIds, hoveredId: state.hoveredPlant, brushedIds, onHoverPlant };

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
            <div><dt>Fossil share of capacity</dt><dd>{country.mw ? formatPct(country.fossilMw / country.mw) : '–'}</dd></div>
            <div>
              <dt>Fossil share of electricity, {REFERENCE_YEAR}</dt>
              <dd>{share2017 == null ? <span className="muted">no data</span> : `${Math.round(share2017)}%`}</dd>
            </div>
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
              <div className="map-toolbar">
                <div className="segmented" role="group" aria-label="Plant layers">
                  {LAYERS.map((l) => (
                    <button
                      key={l.key}
                      type="button"
                      aria-pressed={activeLayer === l}
                      className={activeLayer === l ? 'is-on' : ''}
                      onClick={() => actions.setHiddenFuels(l.hidden)}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                {!activeLayer && (
                  <span className="filter-note">
                    Custom fuel filter ·{' '}
                    <button type="button" className="link-button" onClick={() => actions.setHiddenFuels([])}>show all</button>
                  </span>
                )}
                <div className="basket-summary" aria-live="polite">
                  <span className="basket-dot" aria-hidden="true" />
                  Phase-out basket:{' '}
                  {inBasket.length ? (
                    <>
                      <strong>{plural(inBasket.length, 'plant')}</strong> · {formatMw(d3sum(inBasket, (p) => p.mw))}
                      <button type="button" className="link-button" onClick={() => actions.clearBasket(iso3)}>clear</button>
                    </>
                  ) : (
                    <span className="muted">click plants to add</span>
                  )}
                  {basketElsewhere > 0 && <span className="muted"> (+{plural(basketElsewhere, 'plant')} in other countries)</span>}
                </div>
              </div>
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
                  {...mapProps}
                  part={focused}
                  interactive
                  onClickPlant={onClickPlant}
                  ariaLabel={`Map of ${plural(focused.plants.length, 'power plant')} in ${country.name}, ${partLabel(focused)}. Arrow keys pan, plus and minus zoom, 0 resets, N and P step through plants from largest to smallest, Enter adds the current plant to the phase-out basket.`}
                  onAnnounce={setAnnounce}
                />
                <p className="map-hint" aria-hidden="true">
                  Click a plant to add it to the phase-out basket · scroll to zoom · drag to pan · keyboard: arrows, + / −, 0 reset, N / P step through plants, Enter adds
                </p>
              </div>

              {others.length > 0 && (
                <div className="insets" role="group" aria-label="Other areas of this country">
                  <h3 className="insets-title">{focused.isMain ? 'Detached areas' : 'Other areas'}</h3>
                  <div className="insets-grid">
                    {others.map((part) => (
                      <div key={part.key} className="inset">
                        <PlantMap
                          {...mapProps}
                          part={part}
                          ariaLabel={`${partLabel(part)}: ${plural(part.plants.length, 'plant')}, ${formatMw(part.mw)}. Press Enter to show in the main map.`}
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
          <FuelLegend groups={country.groups} totalMw={country.mw} hidden={state.hiddenFuels} onToggle={actions.toggleFuel} />
          <SizeLegend radius={radius} />
          <AgeLegend country={country} />
          <section className="coverage">
            <h3 className="legend-title">About the data</h3>
            <p>{meta.coverageNote} Absence of a plant here is not evidence that none exists.</p>
            {country.plants > 0 && (
              <p>
                Commissioning year known for {formatInt(country.yearKnown)} of {formatInt(country.plants)} plants ({formatPct(yearShare)}); owner
                known for {formatPct(ownerShare)}.
              </p>
            )}
            {country.gen2017 && (
              <p>
                {REFERENCE_YEAR} generation: {formatTwh(country.gen2017.reported)} reported,{' '}
                {formatTwh(country.gen2017.estimated)} estimated by WRI (for plants without a reported value)
                {country.gen2017.missing > 0 && `, none for ${plural(country.gen2017.missing, 'plant')}`}.
              </p>
            )}
            <p className="muted">
              Source: {meta.publisher}, {meta.dataset} v{meta.version} ({meta.license}).
            </p>
          </section>
        </aside>
      </div>

      <p className="sr-only" aria-live="polite">{announce}</p>
      {tip && <PlantTooltip plant={tip.plant} x={tip.x} y={tip.y} inBasket={basketIds.has(tip.plant.id)} />}
    </>
  );
}

function PlantTooltip({ plant, x, y, inBasket }) {
  const group = FUEL_BY_KEY.get(plant.group);
  const gen = generation2017(plant);
  const cf = capacityFactor(plant);
  const age = plantAge(plant);
  return (
    <Tooltip x={x} y={y}>
      <div className="tooltip-title">{plant.name}</div>
      <TooltipRow label="Fuel">
        <span className="swatch" style={{ background: group.color }} />
        {group.label}
        {plant.fuel !== group.label && <span className="muted"> ({plant.fuel})</span>}
      </TooltipRow>
      {plant.alt && <TooltipRow label="Other fuels">{plant.alt.join(', ')}</TooltipRow>}
      <TooltipRow label="Capacity">{formatMw(plant.mw)}</TooltipRow>
      <TooltipRow label="Commissioned" muted={plant.year == null}>
        {plant.year == null ? 'unknown' : `${plant.year}${plant.yearWeighted ? ' (avg. of units)' : ''}`}
        {age != null && <span className="muted"> · {age >= 0 ? `${age} yr in ${REFERENCE_YEAR}` : `after ${REFERENCE_YEAR}`}</span>}
      </TooltipRow>
      <TooltipRow label="Owner" muted={!plant.owner}>{plant.owner ?? 'unknown'}</TooltipRow>
      <TooltipRow label={`Generation ${REFERENCE_YEAR}`} muted={gen.gwh == null}>
        {gen.gwh == null ? 'no data' : `${formatInt(gen.gwh)} GWh`}
        {gen.source && <span className={`badge is-${gen.source}`}>{gen.source === 'reported' ? 'Reported' : 'Estimated'}</span>}
      </TooltipRow>
      <TooltipRow label="Capacity factor" muted={!cf}>
        {cf ? formatPct(cf.value) : 'no data'}
        {cf?.outOfRange && <span className="badge is-warning" title="A capacity factor must lie between 0% and 100%">⚠ outside 0–100%</span>}
      </TooltipRow>
      {cf?.outOfRange && <div className="tooltip-note">Impossible value: likely a reporting error in the source (shown as recorded).</div>}
      <div className="tooltip-note">{inBasket ? 'In the phase-out basket · click to remove' : 'Click to add to the phase-out basket'}</div>
    </Tooltip>
  );
}
