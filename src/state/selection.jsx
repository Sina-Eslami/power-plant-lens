/**
 * Shared selection state: the single source of truth for linked views.
 *
 * Every view (globe, search, country view, and future comparison views) reads
 * from and writes to this store only; views never talk to each other directly.
 * That is what makes the views "linked": select anywhere, everything updates.
 *
 *   main        ISO3 of the country being advised (or null)
 *   comparison  ISO3 codes of comparison countries, kept SEPARATE from `main`.
 *               Ready for the comparison milestone; no view writes to it yet.
 *               (Planned trigger: shift-click on the globe, see Globe.jsx.)
 *   hovered     ISO3 currently hovered or keyboard-highlighted in ANY view,
 *               so e.g. moving through search results highlights the globe.
 *
 * URL hash sync: `main` (and `comparison`, once used) are mirrored in the hash,
 * e.g. #NLD or #NLD;compare=DEU,BEL, so a view can be shared or reloaded.
 * `hovered` is transient and never written to the URL.
 */
import { createContext, useContext, useEffect, useMemo, useReducer } from 'react';

const SelectionContext = createContext(null);

const initialState = { main: null, comparison: [], hovered: null };

function reducer(state, action) {
  switch (action.type) {
    case 'selectMain':
      if (state.main === action.iso3) return state;
      // A country cannot be both the advised country and its own comparison.
      return { ...state, main: action.iso3, comparison: state.comparison.filter((c) => c !== action.iso3) };
    case 'toggleComparison': {
      if (action.iso3 === state.main) return state;
      const has = state.comparison.includes(action.iso3);
      return { ...state, comparison: has ? state.comparison.filter((c) => c !== action.iso3) : [...state.comparison, action.iso3] };
    }
    case 'clearComparison':
      return { ...state, comparison: [] };
    case 'setHovered':
      return state.hovered === action.iso3 ? state : { ...state, hovered: action.iso3 };
    case 'fromHash':
      return { ...state, main: action.main, comparison: action.comparison };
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
    return { ...initialState, main, comparison };
  });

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
      toggleComparison: (iso3) => dispatch({ type: 'toggleComparison', iso3 }),
      clearComparison: () => dispatch({ type: 'clearComparison' }),
      setHovered: (iso3) => dispatch({ type: 'setHovered', iso3 }),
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
