/**
 * Shared selection state: the single source of truth for linked views.
 *
 * Every view (globe, search, country view, and future comparison views) reads
 * from and writes to this store only; views never talk to each other directly.
 * That is what makes the views "linked": select anywhere, everything updates.
 *
 *   main          ISO3 of the country being advised (or null)
 *   comparison    ISO3 codes of comparison countries, kept SEPARATE from `main`
 *                 (written by shift-click on the globe and "+ compare" in search)
 *   hovered       ISO3 currently hovered or keyboard-highlighted in ANY view,
 *                 so e.g. moving through search results highlights the globe
 *   hoveredPlant  gppd_idnr of the plant under the pointer in ANY plant view
 *   brushed       null, or the gppd_idnr list selected by a brush (plant views
 *                 dim everything else). Cleared when the main country changes.
 *   basket        the phase-out basket: [{ id, iso3 }] in the order added.
 *                 Kept across country changes: it is the advisor's work.
 *   hiddenFuels   fuel-group keys hidden by the legend / layer toggles; one
 *                 filter for every plant view, so they always agree.
 *   presenting    presentation mode (M5): exploratory controls hidden, the
 *                 basket and its impact shown full-screen for a ministry.
 *   resourceLayer 'off' | 'solar' | 'wind' | 'rivers': background under the plant map;
 *                 also set by the potential view when its sliders are used.
 *   assumptions   potential-calculator settings { solar: {share, density},
 *                 wind: {share, density}, offshore: {cf, floating} }; read by
 *                 the potential view, the map highlight and the plan check.
 *   newBuild      legacy area-based new build (km² / GW); no longer set by the
 *                 UI since proposals replaced it (D69), kept at zero.
 *   tab           active analysis tab ('potential' | 'plants' | 'countries' | 'plan'),
 *                 shared so the map's "Planning" button can open the plan.
 *   proposals     proposed new plants per country { [iso3]: [{ id, name, tech, mw, cf, lon, lat, offshore, cfSource? }] };
 *                 lon/lat null = not placed yet (still counts in the plan)
 *   compareMaps   "Compare maps" on (D71); only meaningful with exactly one comparison
 *                 country, and switched off whenever the selection changes.
 *   placement     null, or a proposal being placed on the map:
 *                 { iso3, draft: { name, tech, mw, cf }, point: [lon, lat] | null }
 *
 * SESSION: the plan (basket = retirements, proposals) is kept in sessionStorage,
 * so each country's plan survives reloads for the current browser session.
 *
 * URL hash sync: `main` and `comparison` are mirrored in the hash, e.g. #NLD or
 * #NLD;compare=DEU,BEL, so a view can be shared or reloaded. The rest is
 * session state and never written to the URL.
 */
import { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import { DEFAULTS, NO_NEW_BUILD } from '../data/potential.js';
import { FUEL_GROUPS } from '../data/fuel.js';

/** With a resource background on, only fossil plants are shown by default (D56). */
const NON_FOSSIL = FUEL_GROUPS.filter((g) => g.kind !== 'fossil').map((g) => g.key);

const SelectionContext = createContext(null);

const initialState = { main: null, comparison: [], hovered: null, hoveredPlant: null, brushed: null, basket: [], hiddenFuels: [], presenting: false, resourceLayer: 'off', assumptions: DEFAULTS, newBuild: NO_NEW_BUILD, tab: 'potential', proposals: {}, placement: null, compareMaps: false };

const SESSION_KEY = 'power-plant-lens:plan:v1';
function readSession() {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) ?? 'null');
    return v && Array.isArray(v.basket) && v.proposals && typeof v.proposals === 'object' ? v : null;
  } catch {
    return null;
  }
}
function writeSession(plan) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(plan));
  } catch {
    /* storage unavailable (private mode, quota): the plan simply isn't kept */
  }
}
let proposalSeq = 0;

function reducer(state, action) {
  switch (action.type) {
    case 'clearMain':
      return { ...initialState, basket: state.basket, proposals: state.proposals, assumptions: state.assumptions };
    case 'selectMain':
      if (state.main === action.iso3) return state;
      // A country cannot be both the advised country and its own comparison.
      return { ...state, main: action.iso3, comparison: state.comparison.filter((c) => c !== action.iso3), hoveredPlant: null, brushed: null, newBuild: NO_NEW_BUILD, placement: null, compareMaps: false };
    case 'toggleComparison': {
      if (action.iso3 === state.main) return state;
      const has = state.comparison.includes(action.iso3);
      return { ...state, compareMaps: false, comparison: has ? state.comparison.filter((c) => c !== action.iso3) : [...state.comparison, action.iso3] };
    }
    case 'clearComparison':
      return { ...state, comparison: [], compareMaps: false };
    case 'setCompareMaps':
      return { ...state, compareMaps: !!action.on && state.comparison.length === 1 };
    case 'setHovered':
      return state.hovered === action.iso3 ? state : { ...state, hovered: action.iso3 };
    case 'fromHash': {
      const changed = action.main !== state.main;
      const sameCompare = action.comparison.length === state.comparison.length && action.comparison.every((c, i) => c === state.comparison[i]);
      return { ...state, main: action.main, comparison: action.comparison, ...(changed ? { hoveredPlant: null, brushed: null, newBuild: NO_NEW_BUILD } : {}), ...(changed || !sameCompare ? { compareMaps: false } : {}) };
    }
    case 'setHoveredPlant':
      return state.hoveredPlant === action.id ? state : { ...state, hoveredPlant: action.id };
    case 'setBrushed':
      return { ...state, brushed: action.ids && action.ids.length ? action.ids : action.ids ? [] : null };
    case 'toggleBasket': {
      const has = state.basket.some((b) => b.id === action.id);
      return { ...state, basket: has ? state.basket.filter((b) => b.id !== action.id) : [...state.basket, { id: action.id, iso3: action.iso3 }] };
    }
    case 'addManyToBasket': {
      const have = new Set(state.basket.map((b) => b.id));
      const add = action.ids.filter((id) => !have.has(id)).map((id) => ({ id, iso3: action.iso3 }));
      return add.length ? { ...state, basket: [...state.basket, ...add] } : state;
    }
    case 'removeFromBasket':
      return { ...state, basket: state.basket.filter((b) => b.id !== action.id) };
    case 'clearBasket':
      return { ...state, basket: state.basket.filter((b) => action.iso3 && b.iso3 !== action.iso3) };
    case 'setPresenting':
      return { ...state, presenting: action.on, hovered: null, hoveredPlant: null, placement: null };
    case 'setResourceLayer': {
      if (state.resourceLayer === action.layer) return state;
      const on = action.layer === 'solar' || action.layer === 'wind';
      const wasOn = state.resourceLayer === 'solar' || state.resourceLayer === 'wind';
      // The renewable potential layers start with fossil plants. Rivers retain the existing fleet filters.
      if (on && !wasOn) return { ...state, resourceLayer: action.layer, hiddenFuelsBeforeLayer: state.hiddenFuels, hiddenFuels: NON_FOSSIL };
      // On → off: restore the filter the user had before.
      if (!on && wasOn) return { ...state, resourceLayer: action.layer, hiddenFuels: state.hiddenFuelsBeforeLayer ?? [], hiddenFuelsBeforeLayer: null };
      return { ...state, resourceLayer: action.layer };
    }
    case 'setAssumption':
      return { ...state, assumptions: { ...state.assumptions, [action.group]: { ...state.assumptions[action.group], [action.key]: action.value } } };
    case 'setNewBuild':
      return { ...state, newBuild: { ...state.newBuild, [action.key]: Math.max(0, action.value) } };
    case 'resetAssumptions':
      return { ...state, assumptions: DEFAULTS, newBuild: NO_NEW_BUILD };
    case 'setTab':
      return { ...state, tab: action.tab };
    case 'startPlacement':
      // proposalId: place an existing (unsited) proposal instead of adding a new one.
      return { ...state, placement: { iso3: action.iso3, draft: action.draft, point: null, proposalId: action.proposalId ?? null } };
    case 'addProposal': {
      const proposal = { id: `p${Date.now().toString(36)}${(proposalSeq++).toString(36)}`, lon: null, lat: null, offshore: false, ...action.proposal };
      return { ...state, proposals: { ...state.proposals, [action.iso3]: [...(state.proposals[action.iso3] ?? []), proposal] } };
    }
    case 'setPlacementPoint':
      return state.placement ? { ...state, placement: { ...state.placement, point: action.point } } : state;
    case 'cancelPlacement':
      return { ...state, placement: null };
    case 'confirmPlacement': {
      const pl = state.placement;
      if (!pl?.point) return state;
      if (pl.proposalId) {
        const list = (state.proposals[pl.iso3] ?? []).map((p) => (p.id === pl.proposalId ? { ...p, lon: pl.point[0], lat: pl.point[1], offshore: !!action.offshore } : p));
        return { ...state, placement: null, proposals: { ...state.proposals, [pl.iso3]: list } };
      }
      const proposal = { id: `p${Date.now().toString(36)}${(proposalSeq++).toString(36)}`, ...pl.draft, lon: pl.point[0], lat: pl.point[1], offshore: !!action.offshore };
      return { ...state, placement: null, proposals: { ...state.proposals, [pl.iso3]: [...(state.proposals[pl.iso3] ?? []), proposal] } };
    }
    case 'removeProposal':
      return { ...state, proposals: { ...state.proposals, [action.iso3]: (state.proposals[action.iso3] ?? []).filter((p) => p.id !== action.id) } };
    case 'setHiddenFuels':
      return { ...state, hiddenFuels: action.keys };
    case 'toggleFuel': {
      if (action.isolate) return { ...state, hiddenFuels: FUEL_GROUPS.filter((group) => group.key !== action.key).map((group) => group.key) };
      const hidden = state.hiddenFuels.includes(action.key);
      return { ...state, hiddenFuels: hidden ? state.hiddenFuels.filter((k) => k !== action.key) : [...state.hiddenFuels, action.key] };
    }
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

// --- URL hash (de)serialisation, kept in one place -------------------------
const CODE = /^[A-Z_]{3,}$/;

export function parseHash(hash) {
  const [mainPart, ...params] = hash.replace(/^#/, '').split(';');
  const main = CODE.test(mainPart.toUpperCase()) ? mainPart.toUpperCase() : null;
  const compareParam = params.find((p) => p.startsWith('compare='));
  const comparison = compareParam
    ? compareParam.slice(8).split(',').map((c) => c.toUpperCase()).filter((c) => CODE.test(c) && c !== main)
    : [];
  return { main, comparison };
}

export function serializeHash({ main, comparison }) {
  if (!main) return '';
  return `#${main}${comparison.length ? `;compare=${comparison.join(',')}` : ''}`;
}

/**
 * @param isValid optional (iso3) => boolean; codes in the URL that don't exist
 *                in the data are dropped instead of producing a broken view.
 */
export function SelectionProvider({ children, isValid = () => true }) {
  const [state, dispatch] = useReducer(reducer, initialState, () => {
    const { main, comparison } = parseHash(window.location.hash);
    const plan = readSession();
    return { ...initialState, main, comparison, ...(plan ? { basket: plan.basket, proposals: plan.proposals } : {}) };
  });

  // The plan (retirements + proposals) is kept for the browser session.
  useEffect(() => writeSession({ basket: state.basket, proposals: state.proposals }), [state.basket, state.proposals]);

  // Back/forward buttons and manually edited URLs flow back into the state.
  useEffect(() => {
    const onHashChange = () => dispatch({ type: 'fromHash', ...parseHash(window.location.hash) });
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // State → URL. pushState (not replaceState) so "back" returns to the previous country.
  useEffect(() => {
    const next = serializeHash(state);
    if (next !== window.location.hash && !(next === '' && window.location.hash === '')) {
      window.history.pushState(null, '', next || window.location.pathname + window.location.search);
    }
  }, [state.main, state.comparison]); // eslint-disable-line react-hooks/exhaustive-deps

  const actions = useMemo(
    () => ({
      selectMain: (iso3) => dispatch({ type: 'selectMain', iso3 }),
      clearMain: () => dispatch({ type: 'clearMain' }),
      toggleComparison: (iso3) => dispatch({ type: 'toggleComparison', iso3 }),
      clearComparison: () => dispatch({ type: 'clearComparison' }),
      setHovered: (iso3) => dispatch({ type: 'setHovered', iso3 }),
      setHoveredPlant: (id) => dispatch({ type: 'setHoveredPlant', id }),
      /** ids: array of plant ids, [] for "brush matched nothing", null to clear. */
      setBrushed: (ids) => dispatch({ type: 'setBrushed', ids }),
      toggleBasket: (id, iso3) => dispatch({ type: 'toggleBasket', id, iso3 }),
      addManyToBasket: (ids, iso3) => dispatch({ type: 'addManyToBasket', ids, iso3 }),
      removeFromBasket: (id) => dispatch({ type: 'removeFromBasket', id }),
      /** Without iso3: empty the whole basket; with iso3: only that country's plants. */
      clearBasket: (iso3) => dispatch({ type: 'clearBasket', iso3 }),
      setHiddenFuels: (keys) => dispatch({ type: 'setHiddenFuels', keys }),
      setPresenting: (on) => dispatch({ type: 'setPresenting', on }),
      setResourceLayer: (layer) => dispatch({ type: 'setResourceLayer', layer }),
      setAssumption: (group, key, value) => dispatch({ type: 'setAssumption', group, key, value }),
      resetAssumptions: () => dispatch({ type: 'resetAssumptions' }),
      /** key: 'solar' | 'wind' (km² of new land) | 'offshore' (GW); 0 = no new build. */
      setNewBuild: (key, value) => dispatch({ type: 'setNewBuild', key, value }),
      toggleFuel: (key, isolate = false) => dispatch({ type: 'toggleFuel', key, isolate }),
      setTab: (tab) => dispatch({ type: 'setTab', tab }),
      setCompareMaps: (on) => dispatch({ type: 'setCompareMaps', on }),
      /** draft: { name, tech, mw, cf } → placement mode on the map of iso3. */
      startPlacement: (iso3, draft, proposalId) => dispatch({ type: 'startPlacement', iso3, draft, proposalId }),
      /** A proposal without a site (lon/lat null); counts immediately, placed later. */
      addProposal: (iso3, proposal) => dispatch({ type: 'addProposal', iso3, proposal }),
      setPlacementPoint: (point) => dispatch({ type: 'setPlacementPoint', point }),
      cancelPlacement: () => dispatch({ type: 'cancelPlacement' }),
      confirmPlacement: (offshore) => dispatch({ type: 'confirmPlacement', offshore }),
      removeProposal: (iso3, id) => dispatch({ type: 'removeProposal', iso3, id }),
    }),
    [],
  );

  const validated = useMemo(
    () => ({
      ...state,
      main: state.main && isValid(state.main) ? state.main : null,
      comparison: state.comparison.filter(isValid),
    }),
    [state, isValid],
  );

  const value = useMemo(() => ({ state: validated, actions }), [validated, actions]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection() {
  return useContext(SelectionContext);
}
