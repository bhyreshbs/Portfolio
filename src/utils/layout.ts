/**
 * The page has two layouts. Side by side: the section panel sits left of the desk (768 px wide and up,
 * and not taller than 0.85 wide to high). Stacked: phones and upright tablets, with the heading above
 * the desk and the body on its own card below (the camera uses its "tall" poses). Same breakpoints as
 * the `side:` and `stack:` Tailwind variants in tailwind.config.ts.
 */
export const SIDE_QUERY = "(min-width: 768px) and (min-aspect-ratio: 85/100)";

export function isSideBySide() {
  return window.matchMedia(SIDE_QUERY).matches;
}
