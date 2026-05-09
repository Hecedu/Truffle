import {
  buildDomainCandidates,
  buildRequestedArchiveDate,
  findClosestSnapshotForDate,
  InvalidArchiveDateError,
  searchWaybackForDate,
  WaybackServiceError,
} from './wayback';

function createFetchMock(payload: unknown, ok = true) {
  return jest.fn(async () => ({
    ok,
    json: async () => payload,
  })) as unknown as typeof fetch;
}

describe('wayback helpers', () => {
  test('rejects impossible calendar dates', () => {
    expect(buildRequestedArchiveDate({ day: '31', month: '02', year: '2000' })).toBeNull();
  });

  test('builds a compact Wayback timestamp for valid dates', () => {
    expect(buildRequestedArchiveDate({ day: '21', month: '06', year: '2000' })).toMatchObject({
      isoDate: '2000-06-21',
      waybackTimestamp: '20000621120000',
    });
  });

  test('builds bare-domain and www fallback candidates', () => {
    expect(buildDomainCandidates('https://Example.com/path')).toEqual(['example.com', 'www.example.com']);
    expect(buildDomainCandidates('www.example.com')).toEqual(['www.example.com', 'example.com']);
  });

  test('calls the availability endpoint first and returns its snapshot when available', async () => {
    const fetchImpl = jest.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toBe('/api/wayback/availability?date=2000-06-21&domain=example.com');

      return {
        ok: true,
        json: async () => ({
          alternates: [
            {
              candidate: 'example.com',
              replayUrl: 'https://web.archive.org/web/20000601010101if_/http://example.com/',
              timestamp: '20000601010101',
            },
          ],
          snapshot: {
            candidate: 'www.example.com',
            replayUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
            timestamp: '20000620010101',
          },
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const result = await searchWaybackForDate(
      'https://example.com',
      { day: '21', month: '06', year: '2000' },
      fetchImpl,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      alternates: [
        {
          candidate: 'example.com',
          replayUrl: 'https://web.archive.org/web/20000601010101if_/http://example.com/',
          timestamp: '20000601010101',
        },
      ],
      candidates: [],
      requestedDate: undefined,
      requestedDateLabel: undefined,
      searchedDomain: undefined,
      snapshot: {
        candidate: 'www.example.com',
        replayUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
        timestamp: '20000620010101',
      },
    });
  });

  test('falls back to per-candidate CDX requests when availability has no snapshot', async () => {
    const fetchImpl = jest.fn(async (url: RequestInfo | URL) => {
      const requestUrl = String(url);

      if (requestUrl === '/api/wayback/availability?date=2000-06-21&domain=example.com') {
        return {
          ok: true,
          json: async () => ({
            alternates: [],
            candidates: ['example.com', 'www.example.com'],
            requestedDate: '2000-06-21',
            requestedDateLabel: 'Jun 21, 2000',
            searchedDomain: 'example.com',
            snapshot: null,
          }),
        } as Response;
      }

      expect(requestUrl).toBe('/api/wayback/cdx?date=2000-06-21&domain=example.com&candidate=example.com');

      return {
        ok: true,
        json: async () => ({
          alternates: [],
          candidates: ['example.com', 'www.example.com'],
          requestedDate: '2000-06-21',
          requestedDateLabel: 'Jun 21, 2000',
          searchedDomain: 'example.com',
          snapshot: {
            candidate: 'example.com',
            replayUrl: 'https://web.archive.org/web/20000620010101if_/http://example.com/',
            timestamp: '20000620010101',
          },
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const result = await searchWaybackForDate(
      'example.com',
      { day: '21', month: '06', year: '2000' },
      fetchImpl,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.snapshot).toMatchObject({
      candidate: 'example.com',
      timestamp: '20000620010101',
    });
  });

  test('findClosestSnapshotForDate returns only the top snapshot', async () => {
    const fetchImpl = createFetchMock({
      alternates: [],
      snapshot: {
        candidate: 'www.example.com',
        replayUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
        timestamp: '20000620010101',
      },
    });

    await expect(
      findClosestSnapshotForDate(
        'example.com',
        { day: '21', month: '06', year: '2000' },
        fetchImpl,
      ),
    ).resolves.toEqual({
      candidate: 'www.example.com',
      replayUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
      timestamp: '20000620010101',
    });
  });

  test('surfaces an invalid-date response as a typed error', async () => {
    const fetchImpl = createFetchMock({
      error: 'InvalidArchiveDate',
      message: 'Pick a valid calendar date.',
    }, false);

    await expect(
      findClosestSnapshotForDate(
        'example.com',
        { day: '31', month: '02', year: '2000' },
        fetchImpl,
      ),
    ).rejects.toBeInstanceOf(InvalidArchiveDateError);
  });

  test('surfaces backend failures as service errors', async () => {
    const fetchImpl = createFetchMock({
      error: 'WaybackServiceUnavailable',
      message: 'Wayback CDX search failed.',
    }, false);

    await expect(
      findClosestSnapshotForDate(
        'example.com',
        { day: '21', month: '06', year: '2000' },
        fetchImpl,
      ),
    ).rejects.toBeInstanceOf(WaybackServiceError);
  });
});
