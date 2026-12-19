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
