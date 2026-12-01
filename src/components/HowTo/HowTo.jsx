/**
 * "How to use": the single place for interaction instructions (they used to
 * be hint lines in every view). A non-modal dialog under the header button;
 * closes on Esc, on a click outside and with the close button, and returns
 * focus to the button.
 */
import { useEffect, useRef, useState } from 'react';
import './HowTo.css';

const SECTIONS = [
  {
    title: 'Countries',
    items: [
      ['Advise a country', 'click it on the globe or find it in search. The globe zooms in to show its plants'],
      ['Inspect power plants', 'select a country to see its plants directly on the globe. Use the fuel legend and background controls to explore'],
      ['Compare', 'shift-click a country on the map (zoom out to reach it), or “+ compare” in search; remove with × on its chip'],
      ['Recentre', '“Recentre on …” returns the map to the advised country'],
      ['Compare maps', 'with exactly one comparison country: its plant map opens beside the advised one (same filters and scales); click again to close'],
      ['World overview', 'drag to rotate, scroll to zoom, and switch between fossil share and 2017 grid carbon intensity. The year slider applies to fossil share'],
    ],
  },
  {
    title: 'Plant map',
    items: [
      ['Zoom and pan', 'scroll and drag; zoom out to see other countries (hover for their fossil share)'],
      ['Retire a plant', 'click it (click again to restore); “Planning” opens the plan'],
      ['Filter fuels', 'click a fuel in the legend, or use Fossil / Renewables'],
      ['Other areas', 'click a small inset map to show it in the main map'],
      ['Resource', 'Solar / Wind shows the resource under the plants (and switches to fossil plants only; “No background” restores your filter)'],
    ],
  },
  {
    title: 'Analysis tabs',
    items: [
      ['Plants', 'choose x, y, size and colour; drag in the plot to brush a group (the map shows it); click a point to add it to the basket'],
      ['Potential', 'sliders set the usable land and density; the map shows that land hatched; proposals above the headroom are flagged'],
      ['Phase-out plan', 'find plants by name or fuel, or retire all of a fuel; “restore” / “restore all” undo'],
      ['Match demand', 'choose a technology and “Add plant to match demand”: sized to cover the 2017 demand gap; “Place on map” later is optional'],
      ['Proposed plant', 'enter name, technology, MW and capacity factor, “Add plant”, then pan/zoom and click a site; Confirm or Cancel (Esc)'],
      ['ⓘ', 'hover, focus or click for a short explanation'],
      ['Present', 'a clean view of the plan for a screen share'],
    ],
  },
  {
    title: 'Keyboard',
    items: [
      ['Globe', 'arrows rotate · +/− zoom · Enter advises the centre country · Shift+Enter compares it'],
      ['Map', 'arrows pan · +/− zoom · 0 recentres · N/P step through plants · Enter retires or restores'],
      ['Tabs', 'arrow keys switch tabs; Tab moves between controls'],
      ['Esc', 'closes this panel, or leaves presentation mode'],
    ],
  },
];

export default function HowTo() {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const dlg = useRef(null);
  const closeBtn = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    closeBtn.current?.focus();
    const close = () => {
      setOpen(false);
      btn.current?.focus();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    };
    const onDown = (e) => {
      if (dlg.current?.contains(e.target) || btn.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  return (
    <div className="howto">
      <button ref={btn} type="button" className="howto-button" aria-expanded={open} aria-controls="howto-dialog" onClick={() => setOpen((o) => !o)}>
        How to use
      </button>
      {open && (
        <div ref={dlg} id="howto-dialog" className="howto-dialog" role="dialog" aria-modal="false" aria-labelledby="howto-title">
          <div className="howto-head">
            <h2 id="howto-title">How to use</h2>
            <button
              ref={closeBtn}
              type="button"
              className="howto-close"
              aria-label="Close how to use"
              onClick={() => {
                setOpen(false);
                btn.current?.focus();
              }}
            >
              ×
            </button>
          </div>
          <div className="howto-grid">
            {SECTIONS.map((s) => (
              <section key={s.title}>
                <h3>{s.title}</h3>
                <dl>
                  {s.items.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
