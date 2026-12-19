// The archived page loads in a cross-origin iframe, which only ever reports "loaded".
// Progress shown while waiting is therefore an estimate from elapsed time alone.

/** After this long without a load event, the wait is called out as slow. */
export const SLOW_LOAD_MS = 8000;

/** The estimate never claims more than this before the page reports loaded. */
export const MAX_ESTIMATE = 95;

const TIME_CONSTANT_MS = 4000;

/** A whole percentage that rises quickly, then ever more slowly towards MAX_ESTIMATE. */
export function estimateLoadProgress(elapsedMs: number): number {
  if (Number.isNaN(elapsedMs) || elapsedMs <= 0) {
    return 0;
  }

  return Math.round(MAX_ESTIMATE * (1 - Math.exp(-elapsedMs / TIME_CONSTANT_MS)));
}
