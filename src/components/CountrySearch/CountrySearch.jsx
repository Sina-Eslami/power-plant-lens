/**
 * Country search: a faster path to selection than spinning the globe.
 *
 * Implements the WAI-ARIA 1.2 "combobox with listbox popup" pattern:
 *   - input[role=combobox] owns the listbox via aria-controls / aria-expanded
 *   - the active option is conveyed with aria-activedescendant (focus stays in
 *     the input, so typing never gets interrupted)
 *   - ↑/↓ move, Enter selects, Esc closes (a second Esc clears), Home/End jump
 *   - a polite live region announces the number of results
 * The first match is pre-highlighted, so "type + Enter" is the fastest route.
 * Moving through results previews them on the globe (setHovered): linked views.
 * Shortcut: "/" anywhere focuses the search.
 *
 * Selecting a result calls the same action as a globe click (selectMain), so
 * every linked view responds identically regardless of where selection began.
 * "+ compare" (mouse) or Shift+Enter (keyboard) toggles the result in the
 * comparison set instead (same action as shift-click on the globe); the list
 * stays open so several comparison countries can be added in a row.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useData } from '../../state/data.jsx';
import { useSelection } from '../../state/selection.jsx';
import { formatInt, formatMw } from '../../lib/format.js';
import { buildIndex, search } from './match.js';
import './CountrySearch.css';

export default function CountrySearch() {
  const { countryList } = useData();
  const { state, actions } = useSelection();
  const index = useMemo(() => buildIndex(countryList), [countryList]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();
  const listId = `${id}-listbox`;
  const optionId = (i) => `${id}-option-${i}`;

  const results = useMemo(() => search(index, query), [index, query]);
  const expanded = open && query.trim() !== '';

  // "/" focuses the search from anywhere (unless the user is typing elsewhere).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey) return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t?.isContentEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Preview the active result on the globe.
  const activeIso = expanded ? results[active]?.country.iso3 ?? null : null;
  useEffect(() => {
    if (activeIso) actions.setHovered(activeIso);
  }, [activeIso, actions]);

  // Keep the active option scrolled into view.
  useEffect(() => {
    if (expanded) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  function close() {
    setOpen(false);
    actions.setHovered(null);
  }

  const [compareMsg, setCompareMsg] = useState('');

  function choose(hit) {
    if (!hit) return;
    actions.selectMain(hit.country.iso3);
    setQuery('');
    close();
  }

  function compare(hit) {
    if (!hit) return;
    const c = hit.country;
    if (c.iso3 === state.main) {
      setCompareMsg(`${c.name} is the country being advised.`);
      return;
    }
    const removing = state.comparison.includes(c.iso3);
    actions.toggleComparison(c.iso3);
    setCompareMsg(`${c.name} ${removing ? 'removed from' : 'added to'} the comparison.`);
  }

  function onKeyDown(e) {
    const n = results.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!expanded) setOpen(true);
        else if (n) setActive((a) => (a + 1) % n);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (n) setActive((a) => (a - 1 + n) % n);
        break;
      case 'Home':
        if (expanded && n) { e.preventDefault(); setActive(0); }
        break;
      case 'End':
        if (expanded && n) { e.preventDefault(); setActive(n - 1); }
        break;
      case 'Enter':
        if (expanded && n) {
          e.preventDefault();
          if (e.shiftKey) compare(results[active]);
          else choose(results[active]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        if (expanded) close();
        else setQuery('');
        break;
      default:
    }
  }

  const status = !query.trim()
    ? ''
    : results.length
      ? `${results.length} ${results.length === 1 ? 'country' : 'countries'} found. Use up and down arrows to review, Enter to advise, Shift+Enter to add to or remove from the comparison.`
      : 'No matching country.';

  return (
    <div className="search">
      <label htmlFor={`${id}-input`} className="sr-only">
        Search a country by name or ISO code
      </label>
      <svg className="search-icon" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12.6 12.6 17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <input
        id={`${id}-input`}
        ref={inputRef}
        className="search-input"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && results.length ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck="false"
        placeholder="Search a country (e.g. Netherlands, USA, KEN)"
        value={query}
        onChange={(e) => {
          setCompareMsg('');
          setQuery(e.target.value);
          setActive(0); // first match is always highlighted after typing
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => query && setOpen(true)}
        onBlur={(e) => {
          if (!listRef.current?.contains(e.relatedTarget)) close();
        }}
      />
      <kbd className="search-kbd" aria-hidden="true">/</kbd>

      <ul id={listId} ref={listRef} role="listbox" aria-label="Countries" className="search-list" hidden={!expanded}>
        {expanded && results.length === 0 && <li className="search-empty">No country matches “{query}”</li>}
        {expanded &&
          results.map((hit, i) => {
            const c = hit.country;
            const inCompare = state.comparison.includes(c.iso3);
            return (
              <li
                key={c.iso3}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'search-option is-active' : 'search-option'}
                // mousedown + preventDefault keeps focus in the input
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(hit);
                }}
                onMouseMove={() => setActive(i)}
              >
                <span className="search-option-name">
                  {c.name}
                  {hit.alias && <span className="search-option-alias"> · “{hit.alias}”</span>}
                </span>
                <span className="search-option-meta">
                  {!c.iso3.startsWith('_') && <span className="search-code">{c.iso3}</span>}
                  {c.plants > 0 ? `${formatInt(c.plants)} plants · ${formatMw(c.mw)}` : <em>no plants</em>}
                </span>
                {/* Mouse shortcut; keyboard users have Shift+Enter (announced in the status), so this
                    stays out of the accessibility tree: options must not contain interactive children. */}
                {c.iso3 !== state.main && (
                  <span
                    className={inCompare ? 'search-compare is-on' : 'search-compare'}
                    aria-hidden="true"
                    title={inCompare ? 'Remove from comparison (Shift+Enter)' : 'Add to comparison (Shift+Enter)'}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      compare(hit);
                    }}
                  >
                    {inCompare ? '✓ compare' : '+ compare'}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
      <p className="sr-only" role="status" aria-live="polite">
        {compareMsg || status}
      </p>
    </div>
  );
}
