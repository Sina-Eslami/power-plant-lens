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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { owidValue, useData, useOwid, usePlants, useRenewables, useRivers } from '../../state/data.jsx';
import { RESOURCE_RAMPS } from '../../design/tokens.js';
import { classBreaks } from './resourceLayer.js';
import { landPotential, newLandGeneration } from '../../data/potential.js';
import { ResourceLegend } from './Legends.jsx';
import { coverage } from '../../data/basket.js';
import { useSelection } from '../../state/selection.jsx';
import { FUEL_GROUPS } from '../../data/fuel.js';
import { REFERENCE_YEAR } from '../../data/derive.js';
import { formatInt, formatLonLat, formatMw, formatPct, formatTwh, plural } from '../../lib/format.js';
import PlantTooltip from '../PlantTooltip/PlantTooltip.jsx';
import Info from '../Info/Info.jsx';
import Tooltip, { TooltipRow } from '../Tooltip/Tooltip.jsx';
import Globe from '../Globe/Globe.jsx';
import PlantMap from './PlantMap.jsx';
import { FuelLegend, SizeLegend } from './Legends.jsx';
import { computeParts } from './parts.js';
import { makeRadius } from './encoding.js';
import { geoBounds, geoContains } from 'd3';
import { TECH_BY_KEY } from '../../data/plan.js';
import './CountryView.css';

const FEW_PLANTS = 10;
const NONE = [];

/** Layer presets = sets of hidden fuel groups (the same state the legend toggles). */
const keysWhere = (pred) => FUEL_GROUPS.filter(pred).map((g) => g.key);
const LAYERS = [
  { key: 'all', label: 'Fossil + renewables', hidden: [] },
  { key: 'fossil', label: 'Fossil only', hidden: keysWhere((g) => g.kind !== 'fossil') },
  { key: 'renewable', label: 'Renewables only', hidden: keysWhere((g) => g.kind !== 'renewable') },
];
const sameSet = (a, b) => a.length === b.length && a.every((k) => b.includes(k));

/**
 * role 'main'    the advised country (all editing: retire, place, compare-select)
 * role 'compare' "Compare maps" (D71): the one comparison country's map, read-only
 *                (hover details, own pan/zoom, the shared fuel filter and resource
 *                layer). Both maps then share one size scale and one resource
 *                colour scale, so the same circle or shade means the same in both.
 */
export function useComparing() {
  const { state } = useSelection();
  return state.compareMaps && state.comparison.length === 1 && !!state.main && !state.presenting;
}

export default function CountryView({ role = 'main' }) {
  const { state } = useSelection();
  const layerBridge = useRef({ layer: null, setLayer: null });
  const comparing = useComparing();
  const iso3 = role === 'compare' ? (comparing ? state.comparison[0] : null) : state.main;
  const other = comparing ? (role === 'compare' ? state.main : state.comparison[0]) : null;
  const showPlantMap = !!iso3 && (comparing || state.presenting);
  const showGlobeLayers = role === 'main' && !!iso3 && !showPlantMap;
  if (role === 'compare' && !iso3) return null;
  return (
    <section className={`panel country-panel${role === 'compare' ? ' is-compare' : ''}${showGlobeLayers ? ' has-globe-layers' : ''}`}
      aria-labelledby={role === 'compare' ? 'country-title-compare' : iso3 ? 'country-title' : 'globe-title'}>
      {role === 'main' && <Globe embedded hidden={showPlantMap} layerBridge={layerBridge} />}
      {iso3 && <CountryDetail key={iso3} iso3={iso3} role={role} other={other} layerBridge={showGlobeLayers ? layerBridge : null} />}
    </section>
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

function CountryDetail({ iso3, role = 'main', other = null, layerBridge }) {
  const { countryById, featureById, globeFeatures, meta, fossilShare } = useData();
  const { state, actions } = useSelection();
  const country = countryById.get(iso3);
  const feature = featureById.get(iso3) ?? null;
  const { status, plants } = usePlants(iso3);
  const { data: owid } = useOwid(iso3);
  const { data: renewables } = useRenewables(iso3);
  const [focusKey, setFocusKey] = useState(null);
  const [tip, setTip] = useState(null);
  const [announce, setAnnounce] = useState('');
  const [countryTip, setCountryTip] = useState(null); // { id, x, y } another country under the pointer
  const isCompare = role === 'compare';
  const proposals = isCompare ? NONE : state.proposals[iso3] ?? NONE;
  const placing = !isCompare && state.placement?.iso3 === iso3 && !state.presenting ? state.placement : null;
  // Compare maps (D71): the other map's data, for one shared size and resource scale.
  const { plants: otherPlants } = usePlants(other);
  const { data: otherRenewables } = useRenewables(other);

  // Size scale per advised country (Step 6, see encoding.js): area ∝ capacity for most plants.
  // When two maps are compared, both use the larger of the two countries' largest plants.
  const countryMaxMw = useMemo(() => {
    const all = other ? [...plants, ...otherPlants] : plants;
    return all.length ? Math.max(...all.map((p) => p.mw)) : meta.maxPlantMw;
  }, [plants, otherPlants, other, meta.maxPlantMw]);
  const radius = useMemo(() => makeRadius(countryMaxMw), [countryMaxMw]);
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
  // The comparison map shows no plan (edits stay on the advised country) and no brush (it selects the advised country's plants).
  const basketIds = useMemo(() => (isCompare ? new Set() : new Set(state.basket.map((b) => b.id))), [state.basket, isCompare]);
  const brushedIds = useMemo(() => (state.brushed && !isCompare ? new Set(state.brushed) : null), [state.brushed, isCompare]);
  const onClickPlant = useCallback(
    (plant) => {
      const removing = basketIds.has(plant.id);
      actions.toggleBasket(plant.id, iso3);
      setAnnounce(`${plant.name} ${removing ? 'removed from' : 'added to'} the phase-out basket.`);
    },
    [actions, basketIds, iso3],
  );
  const inBasket = useMemo(() => plants.filter((p) => basketIds.has(p.id)), [plants, basketIds]);

  // Other countries on the map (D67): hover = details + linked highlight, click = advise, shift-click = compare.
  const onHoverCountry = useCallback(
    (id, x, y) => {
      setCountryTip(id ? { id, x, y } : null);
      actions.setHovered(id ?? null);
    },
    [actions],
  );
  const onClickCountry = useCallback(
    (id, shift) => {
      const c = countryById.get(id);
      if (!c) return;
      if (shift) {
        const removing = state.comparison.includes(id);
        actions.toggleComparison(id);
        setAnnounce(`${c.name} ${removing ? 'removed from' : 'added to'} the comparison set.`);
      } else {
        actions.setHovered(null);
        actions.selectMain(id);
      }
    },
    [actions, countryById, state.comparison],
  );
  const shareOf = (id) => owidValue(fossilShare.values[id], fossilShare.years, REFERENCE_YEAR);

  // Placement rules (D69): onshore sites inside this country; offshore wind in water
  // (outside every country polygon). No maritime boundaries in our data, so offshore
  // locations are schematic.
  const landIndex = useMemo(() => globeFeatures.map((f) => ({ f, box: geoBounds(f) })), [globeFeatures]);
  const placementCheck = useMemo(() => {
    if (!placing?.point) return null;
    const offshore = TECH_BY_KEY.get(placing.draft.tech).offshore;
    const [lon, lat] = placing.point;
    if (!offshore) {
      const ok = !!feature && geoContains(feature, placing.point);
      return { ok, offshore, msg: ok ? null : `Onshore sites must be inside ${country.name}` };
    }
    const onLand = landIndex.some(({ f, box: [[w, s], [e, n]] }) => lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e) && geoContains(f, placing.point));
    return { ok: !onLand, offshore, msg: onLand ? 'Offshore wind sites must be in water' : null };
  }, [placing, feature, landIndex, country.name]);
  const preview = useMemo(() => placing?.point ? { point: placing.point, valid: !!placementCheck?.ok } : null, [placing?.point, placementCheck?.ok]);

  // Esc cancels placement.
  useEffect(() => {
    if (!placing) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      actions.cancelPlacement();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [placing, actions]);
  const activeLayer = LAYERS.find((l) => sameSet(l.hidden, state.hiddenFuels));
  const share2017 = owidValue(fossilShare.values[iso3], fossilShare.years, REFERENCE_YEAR);
  const mapProps = { countryFeature: feature, neighbours, radius, hiddenFuels: state.hiddenFuels, basketIds, hoveredId: state.hoveredPlant, brushedIds, onHoverPlant };

  // Resource background (T3): solar PVOUT or wind CF under the plants. Shared state, so
  // the potential view can switch it on and tint the cells its sliders put "in use".
  const layerKey = state.resourceLayer;
  const { data: rivers, status: riverStatus } = useRivers(layerKey === 'rivers' && meta.riverCountries?.includes(iso3) ? iso3 : null);
  const resource = useMemo(() => {
    const record = layerKey !== 'off' ? renewables?.[layerKey] : null;
    if (!record || !record.table.length) return null;
    const ramp = RESOURCE_RAMPS[layerKey];
    const otherRecord = other ? otherRenewables?.[layerKey] : null;
    // Compare maps: one class scale over both countries' tables, so a shade means the same on both maps.
    const breaks = otherRecord?.table?.length
      ? classBreaks({ table: [...record.table, ...otherRecord.table].sort((a, b) => b[0] - a[0]) }, ramp.length)
      : classBreaks(record, ramp.length);
    if (!breaks) return null;
    const format = layerKey === 'solar'
      ? (v) => `Solar here: ${formatInt(v * 365)} kWh/kWp/yr`
      : (v) => `Wind here: ${Math.round(v * 100)}% capacity factor`;
    // Land "in use", best land first, as SHARES of the land (D68): hatched = the estimated
    // POTENTIAL land (Potential tab), solid accent = land the plan's NEW build uses (Phase-out tab).
    // The map cuts its grid by area at these shares, so the highlight moves smoothly with the sliders.
    const a = state.assumptions[layerKey];
    const p = landPotential(record, layerKey, a);
    const nb = newLandGeneration(record, layerKey, state.newBuild[layerKey], a.density, null);
    const potShare = p && p.areaKm2 > 0 ? p.areaKm2 / record.validKm2 : null;
    const newShare = nb.km2 > 0 ? nb.km2 / record.validKm2 : null;
    return { key: layerKey, record, ramp, classOf: breaks.classOf, breaks, format, potShare, newShare, used: p, newUsed: nb.km2 > 0 ? nb : null };
  }, [layerKey, renewables, otherRenewables, other, state.assumptions, state.newBuild]);

  const yearShare = country.plants ? country.yearKnown / country.plants : 0;
  const ownerShare = country.plants ? country.ownerKnown / country.plants : 0;
  const cov = coverage(country, owid);
  const presenting = state.presenting;
  const readOnly = presenting || isCompare; // no plan edits, country picking or placement
  // Presentation: the basket is the focus (everything else faded) and gets name callouts.
  const focusIds = presenting && inBasket.length ? new Set(inBasket.map((p) => p.id)) : brushedIds;
  const boxProps = { ...mapProps, brushedIds: focusIds, labels: presenting };
  const globePlants = useMemo(() => layerBridge ? {
    visible: Uint8Array.from(plants, (plant) => !state.hiddenFuels.includes(plant.group)),
    brushed: brushedIds ? Uint8Array.from(plants, (plant) => brushedIds.has(plant.id)) : null,
    basket: new Set(plants.flatMap((plant, index) => basketIds.has(plant.id) ? [index] : [])),
  } : null, [layerBridge, plants, state.hiddenFuels, brushedIds, basketIds]);

  useLayoutEffect(() => {
    if (!layerBridge) return;
    const bridge = layerBridge.current;
    const layer = {
      ...globePlants, plants, radius, countryFeature: feature, rivers, resource, proposals, preview, placing,
      hovered: plants.findIndex((plant) => plant.id === state.hoveredPlant),
      onHoverPlant, onClickPlant, onPlace: actions.setPlacementPoint,
      keyboardPlant: tip?.plant ?? null,
    };
    bridge.layer = layer;
    bridge.setLayer?.(layer);
  });
  useLayoutEffect(() => {
    if (!layerBridge) return undefined;
    const bridge = layerBridge.current;
    return () => {
      bridge.layer = null;
      bridge.setLayer?.(null);
    };
  }, [layerBridge]);

  const placementDialog = placing && (
    <div className="placement-panel" role="dialog" aria-label={`Place ${placing.draft.name}`}>
      <p className="placement-title">
        <span className="diamond" aria-hidden="true" />
        <strong>{placing.draft.name}</strong> · {TECH_BY_KEY.get(placing.draft.tech).label} · {formatMw(placing.draft.mw)}
      </p>
      <p className={placementCheck && !placementCheck.ok ? 'placement-status is-invalid' : 'placement-status'}>
        {!placing.point
          ? 'Choose a site on the map'
          : placementCheck.ok
            ? `${formatLonLat(placing.point)}${placementCheck.offshore ? ' · schematic offshore location' : ''}`
            : placementCheck.msg}
      </p>
      <div className="placement-actions">
        <button type="button" className="chip-button" onClick={actions.cancelPlacement}>Cancel</button>
        <button type="button" className="chip-button is-primary" disabled={!placementCheck?.ok} onClick={() => actions.confirmPlacement(placementCheck.offshore)}>
          Confirm site
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="country-map-controls">
        <header className="country-header">
          <div>
            <p className={isCompare ? 'eyebrow is-compare' : 'eyebrow'}>{isCompare ? 'Comparison country' : presenting ? 'Proposed phase-out' : 'Country being advised'}</p>
            <h2 id={isCompare ? 'country-title-compare' : 'country-title'} className="country-name">
              {country.name}
              {!iso3.startsWith('_') && <span className="country-code">{iso3}</span>}
            </h2>
          </div>
          {country.plants > 0 && (
            <dl className="country-stats">
              <div>
                <dt>Fossil electricity {REFERENCE_YEAR}</dt>
                <dd>{share2017 == null ? <span className="muted">no data</span> : `${Math.round(share2017)}%`}</dd>
              </div>
              <div><dt>Capacity</dt><dd>{formatMw(country.mw)}</dd></div>
              <div>
                <dt>
                  Coverage
                  {cov && !readOnly && (
                    <Info label="What coverage means">
                      The {formatInt(country.plants)} plants in this database produced {formatTwh((cov.reported + cov.estimated) * 1000)} of {country.name}’s{' '}
                      {formatTwh(cov.national * 1000)} in {REFERENCE_YEAR} ({formatPct(cov.reportedRatio)} reported, the rest estimated by WRI).
                      {cov.ratio > 1.05 ? ' Above 100%: WRI estimates and national totals disagree, so read it as approximate.' : ' The map does not show the rest.'}
                    </Info>
                  )}
                </dt>
                <dd>{cov ? formatPct(cov.ratio) : <span className="muted">–</span>}</dd>
              </div>
            </dl>
          )}
        </header>

        {country.plants === 0 && (
          <p className="notice" role="status">
            No plants recorded in the database
          </p>
        )}
        {country.plants > 0 && country.plants < FEW_PLANTS && (
          <p className="notice" role="status">
            Only {plural(country.plants, 'plant')} recorded: map likely incomplete
          </p>
        )}
        {layerBridge && status === 'loading' && <p className="legend-note" role="status">Loading plants…</p>}
        {layerBridge && status === 'error' && <p className="legend-note" role="status">Could not load plants for {country.name}.</p>}

        {status === 'ready' && focused && !readOnly && (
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
            <div className="segmented" role="group" aria-label="Map background layer">
              {[['off', 'No background'], ['solar', 'Solar'], ['wind', 'Wind'], ['rivers', 'Rivers']].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={layerKey === k}
                  className={layerKey === k ? 'is-on' : ''}
                  disabled={(k === 'solar' || k === 'wind') && !country.hasRenewables}
                  onClick={() => actions.setResourceLayer(k)}
                >
                  {label}
                </button>
              ))}
            </div>
            {!activeLayer && (
              <span className="filter-note">
                Custom filter ·{' '}
                <button type="button" className="link-button" onClick={() => actions.setHiddenFuels([])}>show all</button>
              </span>
            )}
            <button
              type="button"
              className={state.tab === 'plan' ? 'planning-button is-on' : 'planning-button'}
              aria-live="polite"
              onClick={() => actions.setTab('plan')}
            >
              <span className="basket-dot" aria-hidden="true" />
              Planning
              {(inBasket.length > 0 || proposals.length > 0) && (
                <span className="planning-counts"> · {inBasket.length} retired · {proposals.length} proposed</span>
              )}
            </button>
          </div>
        )}
      </div>

      {layerBridge && placing && <div className="globe-placement">{placementDialog}</div>}
      <div className="country-body">
        {!layerBridge && <div className="map-column">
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
                  {presenting && !inBasket.length && <span className="map-hint">No plants selected yet</span>}
                </div>
                <PlantMap
                  {...boxProps}
                  resource={resource}
                  rivers={rivers}
                  part={focused}
                  interactive
                  onClickPlant={readOnly ? undefined : onClickPlant}
                  comparison={state.comparison}
                  hoveredCountry={state.hovered}
                  onHoverCountry={readOnly ? undefined : onHoverCountry}
                  onClickCountry={readOnly || placing ? undefined : onClickCountry}
                  recentreLabel={`Recentre on ${country.name}`}
                  proposals={proposals}
                  placing={!!placing}
                  preview={preview}
                  onPlace={actions.setPlacementPoint}
                  ariaLabel={`Map of ${plural(focused.plants.length, 'power plant')} in ${country.name}, ${partLabel(focused)}. Arrow keys pan, plus and minus zoom, 0 resets, N and P step through plants from largest to smallest, Enter adds the current plant to the phase-out basket.`}
                  onAnnounce={setAnnounce}
                />
                {placementDialog}
              </div>

              {others.length > 0 && (
                <div className="insets" role="group" aria-label="Other areas of this country">
                  {others.map((part) => (
                    <div key={part.key} className="inset" title={part.outsideOutline ? 'Plants whose coordinates fall outside this country’s outline: a territory mapped separately (e.g. Puerto Rico for the USA) or a location error in the source data. Shown as recorded.' : undefined}>
                      <PlantMap
                        {...boxProps}
                        labels={false}
                        part={part}
                        rivers={rivers}
                        ariaLabel={`${partLabel(part)}: ${plural(part.plants.length, 'plant')}, ${formatMw(part.mw)}. Press Enter to show in the main map.`}
                        onActivate={() => setFocusKey(part.isMain ? null : part.key)}
                      />
                      <p className="inset-caption">
                        <span className="inset-name">{part.isMain ? 'Main area' : part.outsideOutline ? 'Outside outline' : 'Detached'}</span>
                        <span>{plural(part.plants.length, 'plant')}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>}

        <aside className="legend-column" aria-label="Legend and data notes">
          <FuelLegend groups={country.groups} totalMw={country.mw} hidden={state.hiddenFuels} onToggle={readOnly ? undefined : actions.toggleFuel} />
          {resource && <ResourceLegend resource={resource} shared={!!other} />}
          {layerKey === 'rivers' && (
            <section aria-label="River layer">
              <h3 className="legend-title">Rivers</h3>
              {rivers ? (
                <>
                  <p className="legend-note">Estimated long-term average flow (m³/s)</p>
                  <ul className="river-key">
                    {['10–<100', '100–<1,000', '1,000+'].map((label, level) => (
                      <li key={label}><svg width="22" height="8" aria-hidden="true"><path d="M1 4H21" className={`map-river map-river-${level}`} /></svg>{label}</li>
                    ))}
                  </ul>
                  <p className="legend-note">Source: <a href="https://www.hydrosheds.org/products/hydrorivers">HydroRIVERS v1.0</a></p>
                </>
              ) : (
                <p className="legend-note" role="status">
                  {riverStatus === 'loading' ? 'Loading rivers…' : riverStatus === 'error' ? 'River data could not be loaded.'
                    : meta.riverCountries ? 'No mapped river reaches at or above 10 m³/s here.' : 'HydroRIVERS source files are needed to build this layer.'}
                </p>
              )}
            </section>
          )}
          <SizeLegend radius={radius} maxMw={countryMaxMw} shared={!!other} />
          {proposals.length > 0 && (
            <p className="legend-note"><span className="diamond legend-diamond" aria-hidden="true" /> Proposed plant</p>
          )}
          {state.comparison.length > 0 && (
            <p className="legend-note"><span className="compare-swatch" aria-hidden="true" /> Comparison country</p>
          )}
          {presenting && inBasket.length > 0 && (
            <p className="legend-note"><span className="basket-dot inline" aria-hidden="true" /> Retired in the plan</p>
          )}
          {!presenting && (
            <details className="coverage">
              <summary className="legend-title">Method &amp; sources</summary>
              <p>{meta.coverageNote} Absence of a plant here is not evidence that none exists.</p>
              {country.plants > 0 && (
                <p>
                  Commissioning year known for {formatInt(country.yearKnown)} of {formatInt(country.plants)} plants ({formatPct(yearShare)}); owner
                  known for {formatPct(ownerShare)}.
                </p>
              )}
              {country.gen2017 && (
                <p>
                  {REFERENCE_YEAR} generation: {formatTwh(country.gen2017.reported)} reported, {formatTwh(country.gen2017.estimated)} estimated by
                  WRI{country.gen2017.missing > 0 && `, none for ${plural(country.gen2017.missing, 'plant')}`}.
                </p>
              )}
              <p className="muted">Source: {meta.publisher}, {meta.dataset} v{meta.version} ({meta.license}).</p>
            </details>
          )}
        </aside>
      </div>

      <p className="sr-only" aria-live="polite">{announce}</p>
      {tip && <PlantTooltip plant={tip.plant} x={tip.x} y={tip.y} inBasket={basketIds.has(tip.plant.id)} />}
      {!tip && countryTip && countryById.get(countryTip.id) && (
        <Tooltip x={countryTip.x} y={countryTip.y}>
          <div className="tooltip-title">{countryById.get(countryTip.id).name}</div>
          <TooltipRow label={`Fossil share ${REFERENCE_YEAR}`} muted={shareOf(countryTip.id) == null}>
            {shareOf(countryTip.id) == null ? 'no data' : `${Math.round(shareOf(countryTip.id))}% of electricity`}
          </TooltipRow>
          <TooltipRow label="Power plants" muted={!countryById.get(countryTip.id).plants}>
            {countryById.get(countryTip.id).plants ? formatInt(countryById.get(countryTip.id).plants) : 'none in database'}
          </TooltipRow>
          {state.comparison.includes(countryTip.id) && <div className="tooltip-note">In comparison</div>}
        </Tooltip>
      )}
    </>
  );
}
