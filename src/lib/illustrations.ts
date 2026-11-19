/**
 * The illustration pack: flat pictures in the site's teal, red and cream, made with Canva's image generator
 * (no words in them), served from public/illustrations. The front page shows the six steps; inside the app
 * they head empty and waiting screens so a teacher can see at a glance what to do next.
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
