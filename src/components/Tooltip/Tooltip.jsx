/**
 * Tooltip: one shared component so every view's details-on-demand look alike.
 * Positioned in viewport coordinates (position: fixed) next to the pointer and
 * flipped away from the window edges so it is never clipped.
 * Purely visual (aria-hidden): each view exposes the same information to
 * assistive technology through its own live region or labels.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import './Tooltip.css';

const OFFSET = 14;

export default function Tooltip({ x, y, children }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x + OFFSET, top: y + OFFSET });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = x + OFFSET + width > window.innerWidth - 8 ? x - OFFSET - width : x + OFFSET;
    const top = y + OFFSET + height > window.innerHeight - 8 ? y - OFFSET - height : y + OFFSET;
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
  }, [x, y, children]);

  return (
    <div ref={ref} className="tooltip" style={pos} aria-hidden="true">
      {children}
    </div>
  );
}

/** Label/value rows used inside tooltips. */
export function TooltipRow({ label, children, muted = false }) {
  return (
    <div className="tooltip-row">
      <span className="tooltip-label">{label}</span>
      <span className={muted ? 'tooltip-value is-muted' : 'tooltip-value'}>{children}</span>
    </div>
  );
}
