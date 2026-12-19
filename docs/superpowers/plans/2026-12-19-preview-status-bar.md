# Era-styled Preview Status Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "Loading archived page..." corner box with a status bar along the bottom of the preview frame that shows what is loading, an estimated progress bar, a slow-load message, and takes the current era's look.

**Architecture:** A pure estimate function (`src/lib/loadProgress.ts`) feeds a self-contained component (`src/PreviewStatusBar.tsx`) that owns its timer, slow state and fade-out. `App.tsx` swaps it in for the current loader div. Era looks are CSS only, scoped under the existing `.App--era-<id>` classes in `src/App.css`.

**Tech Stack:** React 18, TypeScript 4.8, Create React App (Jest + Testing Library), plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-19-preview-status-bar-design.md`

## Global Constraints

- The iframe is cross-origin; `load` is the only signal. Progress is an estimate and never reaches 100% before `load`.
- The archived page must stay visible: the strip overlays the bottom edge only, no dimming.
- Root element keeps class `truffle-preview__loader`, `role='status'`, `aria-live='polite'`. The bar has `role='progressbar'`.
- A percentage number is visible only in the Flash era.
- Slow state begins at 8000 ms. Fade-out lasts 400 ms. Estimate caps at 95.
- `prefers-reduced-motion: reduce`: no stripe, shine or throbber animation, no fade transition.
- No new dependencies. No commits unless the user asks (repo rule for this session).

## Review Focus

- A second search while the first page is still loading: the bar restarts from 0 with the new domain and date (Task 2 test "restarts").
- The page loads in under a frame: the bar still unmounts and leaves no timer running (Task 2 test "load before first tick").
- Snapshot with an unparseable timestamp or a guessed capture date: text falls back to `Opening <domain>` with no date (Task 2 and Task 3 tests).
- Very long domain on a phone: the strip wraps or truncates, never wider than the frame (Task 4 browser check at 375 px).
- Preview closed mid-load: no state update after unmount, no console warning (Task 2 test "unmount").

---

### Task 1: Progress estimate

**Files:**
- Create: `src/lib/loadProgress.ts`
- Test: `src/lib/loadProgress.test.ts`

**Interfaces:**
- Produces: `estimateLoadProgress(elapsedMs: number): number` (integer 0–95), `SLOW_LOAD_MS = 8000`, `MAX_ESTIMATE = 95`.

- [ ] **Step 1: Write the failing tests**

```ts
import { estimateLoadProgress, MAX_ESTIMATE } from './loadProgress';

test('starts at zero and treats negative or NaN time as zero', () => {
  expect(estimateLoadProgress(0)).toBe(0);
  expect(estimateLoadProgress(-50)).toBe(0);
  expect(estimateLoadProgress(NaN)).toBe(0);
});

test('moves fast early and slows down', () => {
  const early = estimateLoadProgress(2000) - estimateLoadProgress(0);
  const late = estimateLoadProgress(12000) - estimateLoadProgress(10000);
  expect(early).toBeGreaterThan(30);
  expect(late).toBeLessThan(early / 4);
});

test('never decreases and never passes the cap', () => {
  let previous = 0;
  for (let ms = 0; ms <= 120000; ms += 500) {
    const value = estimateLoadProgress(ms);
    expect(value).toBeGreaterThanOrEqual(previous);
    expect(value).toBeLessThanOrEqual(MAX_ESTIMATE);
    previous = value;
  }
  expect(estimateLoadProgress(Infinity)).toBe(MAX_ESTIMATE);
});
```

- [ ] **Step 2: Run** `CI=true npm test -- --watchAll=false src/lib/loadProgress.test.ts` — expected: FAIL, module not found.
- [ ] **Step 3: Implement** `Math.round(MAX_ESTIMATE * (1 - Math.exp(-elapsedMs / 4000)))`, guarding non-finite and negative input.
- [ ] **Step 4: Run the same command** — expected: PASS.

### Task 2: `PreviewStatusBar` component

**Files:**
- Create: `src/PreviewStatusBar.tsx`
- Test: `src/PreviewStatusBar.test.tsx`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces: default export `PreviewStatusBar(props: { domain: string; capturedLabel: string | null; replayUrl: string; isLoading: boolean })`.

Markup (class names are what Task 4 styles):

```html
<div class="truffle-preview__loader truffle-status [truffle-status--slow] [truffle-status--done]" role="status" aria-live="polite">
  <span class="truffle-status__throbber" aria-hidden="true"></span>
  <span class="truffle-status__text">…</span>
  <a class="truffle-status__link" target="_blank" rel="noreferrer">Open in a new tab</a>   <!-- slow only -->
  <span class="truffle-status__ascii" aria-hidden="true">[#####.....]</span>                <!-- 10 cells -->
  <div class="truffle-status__bar" role="progressbar" aria-label="Page loading estimate" aria-valuemin="0" aria-valuemax="100" aria-valuenow="N">
    <div class="truffle-status__bar-fill" style="width: N%"></div>
  </div>
  <span class="truffle-status__percent" aria-hidden="true">LOADING N%</span>
</div>
```

Behaviour:
- Text: `Opening {domain} as captured {capturedLabel}`, or `Opening {domain}` when `capturedLabel` is null. Slow text: `Still loading`.
- While `isLoading`, tick every 200 ms from mount time using `estimateLoadProgress`; slow when elapsed ≥ `SLOW_LOAD_MS`.
- When `isLoading` becomes false: value 100, add `--done`, unmount (render `null`) after 400 ms.
- If mounted with `isLoading` false, render nothing.
- Clear all timers on unmount. The caller keys the component by `replayUrl` to restart it.

- [ ] **Step 1: Write the failing tests** (use `jest.useFakeTimers()` and `act`)

```tsx
const props = { domain: 'example.com', capturedLabel: 'Jun 20, 2000', replayUrl: 'https://web.archive.org/web/2000if_/http://example.com/', isLoading: true };

test('says what is loading and starts at zero', () => {
  render(<PreviewStatusBar {...props} />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening example.com as captured Jun 20, 2000');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
});

test('omits the date when the capture date is unknown', () => {
  render(<PreviewStatusBar {...props} capturedLabel={null} />);
  expect(screen.getByRole('status')).toHaveTextContent(/^Opening example\.com/);
  expect(screen.getByRole('status')).not.toHaveTextContent(/as captured/);
});

test('advances with time but stays under 100', () => {
  render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(4000); });
  const value = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'));
  expect(value).toBeGreaterThan(40);
  expect(value).toBeLessThanOrEqual(95);
});

test('switches to the slow message with a new-tab link after 8 seconds', () => {
  render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(7800); });
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.getByRole('status')).toHaveTextContent('Still loading');
  const link = screen.getByRole('link', { name: /open in a new tab/i });
  expect(link).toHaveAttribute('href', props.replayUrl);
  expect(link).toHaveAttribute('target', '_blank');
});

test('snaps to 100 on load, then goes away', () => {
  const { rerender } = render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(1000); });
  rerender(<PreviewStatusBar {...props} isLoading={false} />);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('load before first tick still removes the bar', () => {
  const { rerender } = render(<PreviewStatusBar {...props} />);
  rerender(<PreviewStatusBar {...props} isLoading={false} />);
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(jest.getTimerCount()).toBe(0);
});

test('unmount mid-load leaves no timers', () => {
  const { unmount } = render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(1000); });
  unmount();
  expect(jest.getTimerCount()).toBe(0);
});

test('restarts when remounted under a new key', () => {
  const { rerender } = render(<PreviewStatusBar key='a' {...props} />);
  act(() => { jest.advanceTimersByTime(9000); });
  rerender(<PreviewStatusBar key='b' {...props} domain='other.org' />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening other.org');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
});
```

- [ ] **Step 2: Run** `CI=true npm test -- --watchAll=false src/PreviewStatusBar.test.tsx` — expected: FAIL, module not found.
- [ ] **Step 3: Implement the component** as specified above.
- [ ] **Step 4: Run the same command** — expected: PASS.

### Task 3: Wire into `App.tsx`

**Files:**
- Modify: `src/App.tsx` (loader div at ~line 517), `src/App.test.tsx` (test at ~line 83)

**Interfaces:**
- Consumes: `PreviewStatusBar` from Task 2; existing `snapshotDateLabel`, `isGuessedSnapshot`, `isIframeLoading`, `activeSnapshot`, `searchResult`.

- [ ] **Step 1: Update the existing test** `supports immersive preview navigation controls and iframe loading state`: replace the `/loading archived page/i` assertion with

```tsx
expect(screen.getByRole('status')).toHaveTextContent('Opening example.com as captured Jun 20, 2000');
expect(screen.getByRole('progressbar', { name: /page loading estimate/i })).toBeInTheDocument();
```

(the following `fireEvent.load` / `waitFor` removal assertion stays as is).

- [ ] **Step 2: Run** `CI=true npm test -- --watchAll=false src/App.test.tsx` — expected: that test FAILS.
- [ ] **Step 3: Replace the conditional loader div** with an always-rendered

```tsx
<PreviewStatusBar
  key={activeSnapshot.replayUrl}
  domain={searchResult.searchedDomain || activeSnapshot.candidate}
  capturedLabel={isGuessedSnapshot ? null : snapshotDateLabel}
  replayUrl={activeSnapshot.replayUrl}
  isLoading={isIframeLoading}
/>
```

- [ ] **Step 4: Run** `CI=true npm test -- --watchAll=false` — expected: all suites PASS.

### Task 4: Styles per era

**Files:**
- Modify: `src/App.css` (base rule at ~line 382; each era's block next to its existing `.truffle-loading__bar` rules)

No unit tests: verified in the browser.

- [ ] **Step 1: Base look.** Replace the `.truffle-preview__loader` rule: full-width strip pinned to the bottom of `.truffle-preview__frame-shell` (`left:0; right:0; bottom:0`), flex row, text truncates with ellipsis, bar fixed ~10rem on the right, `--done` fades opacity over 400 ms. Hidden by default: `__throbber`, `__ascii`, `__percent`. Under 768 px the row wraps: text on line one, bar full width on line two.
- [ ] **Step 2: Era looks**, each under `.App--era-<id>`, borrowing colours from that era's existing `.truffle-loading__bar` rules:
  - `hypertext`: no background styling beyond white; show `__ascii`, hide `__bar`.
  - `geocities`, `portal`: `#c0c0c0` strip, bevelled outer edge, sunken text field, show `__throbber` (spinning), fill drawn as navy segments via `repeating-linear-gradient`.
  - `flash`: near-black strip, 10px uppercase letter-spaced type, 2px-high bar, show `__percent`.
  - `aero`, `web2`, `skeuo`: glossy fill with a moving shine highlight.
  - `grunge`: paper-coloured strip, rough inked fill, slight rotation.
  - `bootstrap`: striped animated fill (45° stripes moving).
  - `flat`, `material`: bar becomes a 3–4px line across the full top edge of the strip; text row below.
  - `neumorph`: inset soft-shadow track. `glass`: `backdrop-filter: blur` translucent strip. `neobrutal`: 3px black border, hard offset shadow, loud fill.
- [ ] **Step 3: Dark theme and reduced motion.** `.App--dark` variants where the era's strip is light-on-light; one `@media (prefers-reduced-motion: reduce)` block turning off `__throbber`, stripe and shine animations and the fade transition.
- [ ] **Step 4: Browser check.** `npm start`, search a domain, and for each of the 14 eras confirm: strip visible at the bottom, page visible behind it, bar advances, strip disappears on load. Check 375 px width and dark theme on at least three eras. Throttle or use a slow snapshot to see the 8 s message and link.
- [ ] **Step 5: Run** `CI=true npm test -- --watchAll=false` and `npm run build` — expected: PASS, build succeeds.
