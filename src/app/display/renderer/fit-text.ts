/**
 * Shrinks `.srd-fit` texts that do not fit their box (names never wrap). Measures the current DOM, so call it after
 * rendering. Down to 50 %; below that the CSS ellipsis takes over. Pixel mode snaps to whole pixels.
 * Resets, measures and writes in separate passes, so the browser lays out only once.
 */
export function fitTexts(root: HTMLElement, shrink: boolean, pixel: boolean) {
  const elements = Array.from(root.querySelectorAll<HTMLElement>('.srd-fit'));
  for (const element of elements) {
    if (element.style.fontSize) element.style.fontSize = '';
  }
  if (!shrink) return;

  const changes: [HTMLElement, string][] = [];
  for (const element of elements) {
    const available = element.clientWidth;
    const needed = element.scrollWidth;
    // strict: scrollWidth rounds up, so any excess means the ellipsis is showing
    if (available <= 0 || needed <= available) continue;
    const ratio = Math.max(0.5, (available / needed) * 0.98);
    if (pixel) {
      const base = parseFloat(getComputedStyle(element).fontSize);
      changes.push([element, `${Math.max(1, Math.floor(base * ratio))}px`]);
    } else {
      changes.push([element, `${ratio}em`]);
    }
  }
  for (const [element, size] of changes) element.style.fontSize = size;
}
