/**
 * Info (ⓘ): progressive disclosure for the one explanation a view may need.
 * At most one per view, at most two short sentences.
 *
 * Opens on hover and on keyboard focus (transient), and stays open after a
 * click (pinned) so it also works on touch. Esc or a click outside closes it.
 * The popover is position: fixed (like Tooltip), so panels with overflow:
 * hidden never clip it.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import './Info.css';

export default function Info({ label, children }) {
  const [pinned, setPinned] = useState(false);
  const [peek, setPeek] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const pop = useRef(null);
  const id = useId();
  const open = pinned || peek;

  useLayoutEffect(() => {
    if (!open || !btn.current || !pop.current) return;
    const b = btn.current.getBoundingClientRect();
    const { width, height } = pop.current.getBoundingClientRect();
    const left = Math.min(Math.max(8, b.left + b.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = b.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? b.top - 6 - height : below;
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // keeps Esc from also leaving presentation mode
      setPinned(false);
      setPeek(false);
    };
    const onDown = (e) => {
      if (btn.current?.contains(e.target) || pop.current?.contains(e.target)) return;
      setPinned(false);
      setPeek(false);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  return (
    <span className="info" onPointerEnter={() => setPeek(true)} onPointerLeave={() => setPeek(false)}>
      <button
        ref={btn}
        type="button"
        className={pinned ? 'info-button is-on' : 'info-button'}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setPinned((p) => !p)}
        onFocus={() => setPeek(true)}
        onBlur={() => setPeek(false)}
      >
        ⓘ
      </button>
      {open && (
        <span ref={pop} id={id} role="tooltip" className="info-pop" style={pos ?? { left: -9999, top: 0 }}>
          {children}
        </span>
      )}
    </span>
  );
}
