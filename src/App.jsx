/**
 * App shell: page layout and the list of linked views.
 *
 * LAYOUT (fits one screen, no page scroll, from about 1100 × 620 px up):
 *   Exploration   globe (overview, select) | country plant map | analysis tabs
 *                 (Plants / Countries / Phase-out plan)
 *   Presentation  country plant map with the basket highlighted | impact
 *                 KPIs + energy balance + potential summary (+ country
 *                 comparison when a comparison set was chosen) (M5, T2, D64)
 *   After a country is selected, the globe shrinks to a small inset (D63).
 * Smaller screens fall back to one scrolling column.
 *
 * Adding a view later = write a self-contained component that reads/writes
 * useSelection() and useData(), then place it here (or add an analysis tab).
 */
import { useCallback, useEffect } from 'react';
import { useData, useDataState } from './state/data.jsx';
import { SelectionProvider, useSelection } from './state/selection.jsx';
import CountrySearch from './components/CountrySearch/CountrySearch.jsx';
import Globe from './components/Globe/Globe.jsx';
import CountryView from './components/CountryView/CountryView.jsx';
import ComparisonBar from './components/ComparisonBar/ComparisonBar.jsx';
import CountryComparison from './components/CountryComparison/CountryComparison.jsx';
import AnalysisPanel from './components/AnalysisPanel/AnalysisPanel.jsx';
import PhaseOutPanel from './components/PhaseOut/PhaseOutPanel.jsx';
import HowTo from './components/HowTo/HowTo.jsx';
import PotentialView from './components/Potential/PotentialView.jsx';

export default function App() {
  const { status, data, error } = useDataState();
  const isValid = useCallback((iso3) => !!data?.countryById.has(iso3), [data]);

  if (status === 'loading') return <div className="status-screen" role="status">Loading map and plant data…</div>;
  if (status === 'error') {
    return (
      <div className="status-screen" role="alert">
        <div>
          <p>The data files could not be loaded ({error.message}).</p>
          <p>
            Start the app with <code>npm run dev</code>, which generates <code>public/data/</code> from the raw CSV first.
          </p>
        </div>
      </div>
    );
  }

  return (
    <SelectionProvider isValid={isValid}>
      <Shell />
    </SelectionProvider>
  );
}

function Shell() {
  const { meta, countryById } = useData();
  const { state, actions } = useSelection();
  const presenting = state.presenting && !!state.main;

  // Esc leaves presentation mode (unless a control inside handles Esc itself).
  useEffect(() => {
    if (!presenting) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) actions.setPresenting(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, actions]);

  return (
    <div className={presenting ? 'app is-presenting' : state.main ? 'app has-selection' : 'app'}>
      <header className="app-header">
        <div className="brand">
          <h1 className="app-title">Power Plant Lens</h1>
          {!presenting && (
            <p className="app-subtitle">
              {meta.plants.toLocaleString('en')} plants · {meta.countries} countries
            </p>
          )}
        </div>
        {presenting ? (
          <p className="present-context">
            {state.comparison.length > 0 && <>Compared with {state.comparison.map((c) => countryById.get(c)?.name ?? c).join(', ')}</>}
          </p>
        ) : (
          <>
            <ComparisonBar />
            <CountrySearch />
            <HowTo />
          </>
        )}
        <button
          type="button"
          className={presenting ? 'present-button is-on' : 'present-button'}
          aria-pressed={presenting}
          disabled={!state.main}
          title={state.main ? (presenting ? 'Back to exploration (Esc)' : 'Clean view for a screen share') : 'Select a country first'}
          onClick={() => actions.setPresenting(!presenting)}
        >
          {presenting ? 'Exit presentation' : 'Present'}
        </button>
      </header>

      <main className="app-main">
        {presenting ? (
          <>
            <CountryView />
            <section className="panel summary-panel" aria-label="Impact of the proposed phase-out">
              <h2 className="panel-title">Impact of the proposal</h2>
              <PhaseOutPanel presenting />
              <h3 className="legend-title summary-subtitle">Renewable potential</h3>
              <PotentialView summary />
              {state.comparison.length > 0 && (
                <>
                  <h3 className="legend-title summary-subtitle">Electricity mix compared</h3>
                  <CountryComparison compact />
                </>
              )}
            </section>
          </>
        ) : (
          <>
            <Globe />
            <CountryView />
            <AnalysisPanel />
          </>
        )}
      </main>

      <footer className="app-footer">
        Data: <a href={meta.url}>{meta.publisher}, {meta.dataset} v{meta.version}</a> ({meta.license}) ·{' '}
        <a href={meta.owid.url}>{meta.owid.publisher}, {meta.owid.dataset}</a> ({meta.owid.license}) ·{' '}
        {meta.renewables && (
          <>
            <a href={meta.renewables.solar.url}>{meta.renewables.solar.short}</a> (CC BY 4.0) · <a href={meta.renewables.wind.url}>{meta.renewables.wind.short}</a> (CC BY 4.0) ·
            World Bank Data360 offshore potential (CC BY 4.0) ·{' '}
          </>
        )}
        Boundaries: Natural Earth (public
        domain); shown for reference, implying no position on disputed territories.
      </footer>
    </div>
  );
}
