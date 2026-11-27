/**
 * Read design tokens (CSS custom properties) from JavaScript, so D3 drawings on
 * <canvas> use the same values as the stylesheet instead of duplicating them.
 */
export function readTokens(names, el = document.documentElement) {
  const style = getComputedStyle(el);
  return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(`--${n}`).trim()]));
}
