import { DEFAULT_ERA_ID, DESIGN_ERAS, formatEraYears, getEraById, isEraId } from './eras';

test('eras are ordered by the year they began, each starting in a year of its own', () => {
  for (let index = 1; index < DESIGN_ERAS.length; index += 1) {
    expect(DESIGN_ERAS[index].from).toBeGreaterThan(DESIGN_ERAS[index - 1].from);
  }
});

test('every era ends no earlier than it began, and every year since 1990 has a look', () => {
  DESIGN_ERAS.forEach((era) => expect(era.to).toBeGreaterThanOrEqual(era.from));
  for (let year = 1990; year <= 2026; year += 1) {
    expect(DESIGN_ERAS.some((era) => era.from <= year && year <= era.to)).toBe(true);
  }
});

test('every era can be looked up by its id', () => {
  DESIGN_ERAS.forEach((era) => {
    expect(isEraId(era.id)).toBe(true);
    expect(getEraById(era.id)).toBe(era);
  });
});

test('rejects ids that are not eras', () => {
  expect(isEraId('vaporwave')).toBe(false);
  expect(isEraId(null)).toBe(false);
});

test('the default era is the original look', () => {
  expect(getEraById(DEFAULT_ERA_ID).name).toBe('Homepage era');
});

test('formats closed and still-running year ranges', () => {
  expect(formatEraYears(getEraById('hypertext'))).toBe('1990–1994');
  expect(formatEraYears(getEraById('web2'))).toBe('2005–2009');
  expect(formatEraYears(getEraById('flash'))).toBe('1999–2005');
  expect(formatEraYears(getEraById('neobrutal'))).toBe('2023–present');
});

test('wikipedia links, where present, point at English Wikipedia articles', () => {
  DESIGN_ERAS.forEach((era) => {
    if (era.wikipedia) {
      expect(era.wikipedia).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\/\S+$/);
    }
  });
});
