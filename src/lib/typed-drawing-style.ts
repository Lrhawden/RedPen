/**
 * How a drawn answer looks, as sizes in pixels for a picture `width` pixels wide, so the drawing pad
 * on screen and the image the markers get (typed-drawing.browser.ts) draw it the same way. Pure.
 */
export function drawStyle(width: number) {
  return {
    colour: "#1d3b8f",
    line: Math.max(2, width * 0.0035),
    cross: Math.max(5, width * 0.011),
    font: Math.max(12, width * 0.024),
  };
}
