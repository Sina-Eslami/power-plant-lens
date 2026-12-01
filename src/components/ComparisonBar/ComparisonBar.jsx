/**
 * Comparison bar: shows the country being advised and the comparison set as
 * removable chips (T4). It is the one place where the comparison set is
 * visible as a list, so it can also be edited without the globe.
 * Reads/writes: selection.main, selection.comparison, setHovered (hovering a
 * chip outlines that country on the globe: linked highlighting).
 */
import { useData } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import './ComparisonBar.css';

export default function ComparisonBar() {
  const { countryById } = useData();
  const { state, actions } = useSelection();
  if (!state.main) return null;
  const main = countryById.get(state.main);
  const hover = (iso3) => ({ onPointerEnter: () => actions.setHovered(iso3), onPointerLeave: () => actions.setHovered(null) });
  return (
    <div className="compare-bar" role="group" aria-label="Country being advised and comparison set">
      <span className="compare-label">Advising</span>
      <span className="chip is-main" {...hover(state.main)}>
        {main?.name ?? state.main}
        <button type="button" className="chip-remove" aria-label={`Deselect ${main?.name ?? state.main} and return to the globe`} onClick={actions.clearMain}>
          ×
        </button>
      </span>
      {state.comparison.length > 0 && <span className="compare-label">compared with</span>}
      <ul className="chips">
        {state.comparison.map((iso3) => (
          <li key={iso3} className="chip is-compare" {...hover(iso3)}>
            {countryById.get(iso3)?.name ?? iso3}
            <button
              type="button"
              className="chip-remove"
              aria-label={`Remove ${countryById.get(iso3)?.name ?? iso3} from the comparison`}
              onClick={() => {
                actions.toggleComparison(iso3);
                actions.setHovered(null);
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {state.comparison.length === 1 && (
        <button
          type="button"
          className={state.compareMaps ? 'compare-maps-button is-on' : 'compare-maps-button'}
          aria-pressed={state.compareMaps}
          onClick={() => actions.setCompareMaps(!state.compareMaps)}
        >
          Compare maps
        </button>
      )}
      {state.comparison.length > 1 && (
        <button type="button" className="link-button" onClick={actions.clearComparison}>
          Clear all
        </button>
      )}
    </div>
  );
}
