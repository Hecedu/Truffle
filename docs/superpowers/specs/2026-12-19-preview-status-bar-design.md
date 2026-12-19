# Era-styled status bar for the archived-page preview

## Intent

Once a snapshot is found, the archived page loads inside the preview iframe. This is
usually the longest wait in the app, and today it is covered only by a small
"Loading archived page..." box in the bottom-left corner, identical in every era.
Replace it with a status bar that says what is loading, gives a sense of progress, handles
slow loads, and is drawn in the current design era's style.

## Goals

- A strip pinned to the bottom of the preview frame while the iframe loads.
- Text: `Opening <domain> as captured <capture date>` (capture date from the snapshot
  timestamp via `formatSnapshotDateLabel`; falls back to `Opening <domain>` if unparseable).
- An estimated progress bar: fast at first, slowing asymptotically, never reaching 100%
  on its own; snaps to 100% when the iframe fires `load`, then the strip fades out.
- After about 8 seconds without `load`: text becomes "Still
  loading" plus a link that opens the snapshot's replay URL in a new tab.
- Styled per era, reusing each era's existing loading-bar look.
- The archived page stays visible and paints behind the strip.

## Non-goals

- Real load percentages. The iframe is cross-origin (web.archive.org); `load` is the only
  signal available.
- Changing the search loading screen.
- Detecting failed loads (cross-origin iframes do not report them); the slow-load link is
  the escape hatch.

## Anti-goals

- Hiding or dimming the archived page while it loads.
- A bar that sits at 100% while the page is still loading, or that implies precision.
  A percentage number is shown only in the Flash era, where a preloader count is the idiom.

## Constraints

- `role='status'` with `aria-live='polite'`; the bar has `role='progressbar'`. The element
  keeps the `truffle-preview__loader` class so existing tests and selectors still work.
- Respect `prefers-reduced-motion`: no throbber or stripe animation, no fade.
- Must work on phones (strip wraps to two lines rather than overflowing) and in dark theme.
- Restarts cleanly when the active snapshot changes.

## Approaches

1. **Era-styled status bar at the bottom of the frame** (chosen). Most on-brand, keeps the
   page visible. Needs per-era CSS; eras share looks where they can.
2. **Keep the pig search screen up until the page loads.** One continuous story, but hides
   a page that is often readable long before `load` fires.
3. **Plain thin bar across the top, same in every era.** Cheapest, but generic.

Chosen by the user: approach 1.

## Design

- **Progress estimate** (my call): a pure function `estimateLoadProgress(elapsedMs)` in
  `src/lib/loadProgress.ts`, `1 - exp(-elapsed / 4000)` scaled to cap at 95%. Unit tested.
- **Component** (my call): `src/PreviewStatusBar.tsx`, taking `domain`, `capturedLabel`,
  `replayUrl`, `isLoading`. It owns the timer, the slow state (8 s) and the fade-out
  (stays mounted ~400 ms at 100% after load, then unmounts). `App.tsx` renders it in place
  of the current loader div, keyed by replay URL.
- **Era looks** (my call), as CSS under `.App--era-<id>` in `src/App.css`:
  - hypertext: plain text line with an ASCII bar `[#####.....]`, no styling.
  - geocities, portal: grey bevelled browser status bar, sunken text field, segmented
    navy blocks.
  - flash: dark strip, tiny uppercase type, thin bar and a `LOADING 87%` count.
  - aero, web2, skeuo: glossy bar with a moving shine, matching each era's existing
    loading bar.
  - grunge: paper strip with a hand-inked bar.
  - bootstrap: striped animated progress bar.
  - flat, material: full-width thin linear bar with a text row above.
  - neumorph: inset soft track. glass: frosted strip. neobrutal: thick outline, hard
    shadow, loud fill.

## Left to the builder

Exact colours, spacing and animation timings per era, guided by the era's existing styles.
