/**
 * The illustration pack: unDraw illustrations (drawn by Katerina Limpitsouni, MIT licence, notice in
 * public/illustrations/UNDRAW_LICENSE.txt), one consistent hand-drawn style, with unDraw's accent colour
 * changed to the site's teal, served from public/illustrations as SVG. The front page shows the six steps; inside the app
 * they head empty and waiting screens so a teacher can see at a glance what to do next.
 */
export const ILLUSTRATIONS = {
  addTest: "/illustrations/add-test.svg",
  markScheme: "/illustrations/mark-scheme.svg",
  classList: "/illustrations/class-list.svg",
  print: "/illustrations/print.svg",
  scan: "/illustrations/scan.svg",
  feedback: "/illustrations/feedback.svg",
  welcome: "/illustrations/welcome.svg",
  marking: "/illustrations/marking.svg",
  review: "/illustrations/review.svg",
  done: "/illustrations/done.svg",
  notFound: "/illustrations/not-found.svg",
} as const;
export type Illustration = keyof typeof ILLUSTRATIONS;
