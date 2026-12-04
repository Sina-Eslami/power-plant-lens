/**
 * Analysis panel: the third column, one tab per analytical task.
 *   Potential     renewable potential vs. use        (T1, T5)  ← first: the main question
 *   Plants        plant comparison scatter + table   (T4, T2)
 *   Countries     country comparison                  (T4, T1)
 *   Phase-out     basket impact + system balance      (T2, T5)
 *
 * WHY TABS: the dashboard must fit one screen without scrolling (screen-share
 * at laptop resolution). The two spatial views (globe and country map) stay
 * visible at all times, because every tab links to them (brush → map, row
 * hover → globe, basket ↔ map). The tabs hold views for different steps of
 * the workflow, which are rarely needed at the same moment; juxtaposing them
 * all would shrink every chart below readable size.
 * Pattern: WAI-ARIA tabs (arrow keys move between tabs, automatic activation).
 */
import { useRef } from 'react';
import { useSelection } from '../../state/selection.jsx';
import PlantScatter from '../PlantScatter/PlantScatter.jsx';
import CountryComparison from '../CountryComparison/CountryComparison.jsx';
import PhaseOutPanel from '../PhaseOut/PhaseOutPanel.jsx';
import PotentialView from '../Potential/PotentialView.jsx';
import './AnalysisPanel.css';

const TABS = [
  { key: 'potential', label: 'Potential', tasks: 'T1 · T5' },
  { key: 'plants', label: 'Plants', tasks: 'T4 · T2' },
  { key: 'countries', label: 'Countries', tasks: 'T4 · T1 (reference)' },
  { key: 'plan', label: 'Phase-out plan', tasks: 'T2 · T5' },
];

export default function AnalysisPanel() {
  const { state, actions } = useSelection();
  const tab = state.tab; // shared: the map's "Planning" button opens the plan
  const setTab = actions.setTab;
  const refs = useRef({});
  const inBasket = state.basket.filter((b) => b.iso3 === state.main).length + (state.proposals[state.main]?.length ?? 0);

  function onKeyDown(e) {
    const i = TABS.findIndex((t) => t.key === tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    setTab(t.key);
    refs.current[t.key]?.focus();
  }

  return (
    <section className="panel analysis-panel" aria-label="Analysis">
      <div className="tabs" role="tablist" aria-label="Analysis views" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.key}
            ref={(el) => (refs.current[t.key] = el)}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`tabpanel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            className={tab === t.key ? 'tab is-on' : 'tab'}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.key === 'countries' && state.comparison.length > 0 && <span className="tab-count">{state.comparison.length + 1}</span>}
            {t.key === 'plan' && inBasket > 0 && <span className="tab-count is-accent">{inBasket}</span>}
          </button>
        ))}
      </div>
      <div className="tab-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {!state.main ? (
          <p className="panel-hint">No country selected yet</p>
        ) : tab === 'potential' ? (
          <PotentialView />
        ) : tab === 'plants' ? (
          <PlantScatter />
        ) : tab === 'countries' ? (
          <CountryComparison />
        ) : (
          <PhaseOutPanel />
        )}
      </div>
    </section>
  );
}
