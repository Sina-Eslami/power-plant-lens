/**
 * App shell: page layout and the list of linked views.
 *
 * Adding a view later (e.g. a comparison chart) = write a self-contained
 * component that reads/writes useSelection() and useData(), then place it
 * here. No existing view needs to change.
 */
import { useCallback } from 'react';
import { useDataState } from './state/data.jsx';
import { SelectionProvider } from './state/selection.jsx';
import CountrySearch from './components/CountrySearch/CountrySearch.jsx';
import Globe from './components/Globe/Globe.jsx';
import CountryView from './components/CountryView/CountryView.jsx';
import ComparisonBar from './components/ComparisonBar/ComparisonBar.jsx';
import CountryComparison from './components/CountryComparison/CountryComparison.jsx';
import PlantScatter from './components/PlantScatter/PlantScatter.jsx';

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
      <div className="app">
        <header className="app-header">
          <div>
            <h1 className="app-title">Power Plant Lens</h1>
            <p className="app-subtitle">
              {data.meta.plants.toLocaleString('en')} power plants in {data.meta.countries} countries: choose the country you are advising
            </p>
          </div>
          <CountrySearch />
          <ComparisonBar />
        </header>
        <main className="app-main">
          <Globe />
          <CountryView />
          <PlantScatter />
          <CountryComparison />
        </main>
        <footer className="app-footer">
          Data: <a href={data.meta.url}>{data.meta.publisher}, {data.meta.dataset} v{data.meta.version}</a> ({data.meta.license}) ·{' '}
          <a href={data.meta.owid.url}>{data.meta.owid.publisher}, {data.meta.owid.dataset}</a> ({data.meta.owid.license}) ·
          Boundaries: Natural Earth via world-atlas (public domain). Boundaries are shown for reference and imply no position on disputed territories.
        </footer>
      </div>
    </SelectionProvider>
  );
}
