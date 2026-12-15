import { DEFAULT_ERA_ID, DESIGN_ERAS, formatEraYears, getEraById, isEraId } from './eras';

test('eras run oldest to newest without gaps or overlaps', () => {
  for (let index = 1; index < DESIGN_ERAS.length; index += 1) {
    expect(DESIGN_ERAS[index].from).toBe(DESIGN_ERAS[index - 1].to + 1);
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
  expect(formatEraYears(getEraById('neobrutal'))).toBe('2023–present');
});

test('wikipedia links, where present, point at English Wikipedia articles', () => {
  DESIGN_ERAS.forEach((era) => {
    if (era.wikipedia) {
      expect(era.wikipedia).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\/\S+$/);
    }
  });
});
