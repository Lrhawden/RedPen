/**
 * The illustration pack: one monoline style (single-weight rounded strokes in the site's teal, a red accent, on
 * cream), made with Canva's image generator from one chosen style sample and then each picture generated with that
 * sample as its style reference, so the set matches. Each shows the objects of its step, not people. Served from
 * public/illustrations as WebP.
 */
export const ILLUSTRATIONS = {
  addTest: "/illustrations/add-test.webp",
  markScheme: "/illustrations/mark-scheme.webp",
  classList: "/illustrations/class-list.webp",
  print: "/illustrations/print.webp",
  scan: "/illustrations/scan.webp",
  feedback: "/illustrations/feedback.webp",
  welcome: "/illustrations/welcome.webp",
  marking: "/illustrations/marking.webp",
  review: "/illustrations/review.webp",
  done: "/illustrations/done.webp",
  notFound: "/illustrations/not-found.webp",
} as const;
export type Illustration = keyof typeof ILLUSTRATIONS;
