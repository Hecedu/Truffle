const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildCdxQueryUrl,
  parseRequestedDate,
  searchAvailabilityForClosestSnapshot,
  searchCdxForClosestSnapshot,
} = require('./cdx');

test('parseRequestedDate rejects impossible dates', () => {
  assert.equal(parseRequestedDate('2019-02-31'), null);
});

test('buildCdxQueryUrl uses bounded before-query parameters', () => {
  const requestedDate = parseRequestedDate('2019-02-21');
  const url = new URL(buildCdxQueryUrl('https://web.archive.org/cdx/search/cdx', {
    candidate: 'apple.com',
    direction: 'before',
    requestedDate,
  }));

  assert.equal(url.searchParams.get('url'), 'apple.com');
  assert.equal(url.searchParams.get('to'), '20190221120000');
  assert.equal(url.searchParams.get('limit'), '-10');
  assert.equal(url.searchParams.get('fastLatest'), 'true');
  assert.equal(url.searchParams.get('output'), 'json');
  assert.equal(url.searchParams.get('collapse'), 'digest');
  assert.equal(url.searchParams.getAll('filter')[0], 'statuscode:200');
});

test('searchCdxForClosestSnapshot ranks captures around the requested date', async () => {
  const requestedUrls = [];
  const fetchImpl = async (url) => {
    requestedUrls.push(url);

    const searchUrl = new URL(url);
    const candidate = searchUrl.searchParams.get('url');
    const direction = searchUrl.searchParams.has('to') ? 'before' : 'after';

    const payloads = {
      'apple.com:before': [
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
        ['20190221090000', 'http://apple.com/', '200', 'text/html', 'digest-1'],
      ],
      'apple.com:after': [
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
        ['20190222120000', 'https://apple.com/', '200', 'text/html', 'digest-2'],
      ],
      'www.apple.com:before': [
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
        ['20190221090000', 'https://www.apple.com/', '200', 'text/html', 'digest-3'],
      ],
      'www.apple.com:after': [
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
      ],
    };

    const payload = payloads[`${candidate}:${direction}`];

    return {
      ok: true,
      json: async () => payload,
    };
  };

  const result = await searchCdxForClosestSnapshot('apple.com', '2019-02-21', { fetchImpl });

  assert.equal(requestedUrls.length, 2);
  assert.equal(result.snapshot.candidate, 'apple.com');
  assert.equal(result.snapshot.timestamp, '20190221090000');
  assert.match(result.snapshot.replayUrl, /web\/20190221090000if_\//);
  assert.equal(result.alternates.length, 1);
});

test('searchCdxForClosestSnapshot tolerates one failed side query when another side succeeds', async () => {
  const fetchImpl = async (url) => {
    const searchUrl = new URL(url);
    const candidate = searchUrl.searchParams.get('url');
    const direction = searchUrl.searchParams.has('to') ? 'before' : 'after';

    if (candidate === 'apple.com' && direction === 'before') {
      throw new Error('timeout');
    }

    return {
      ok: true,
      json: async () => ([
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
        ['20190221150000', `https://${candidate}/`, '200', 'text/html', `${candidate}-${direction}`],
      ]),
    };
  };

  const result = await searchCdxForClosestSnapshot('apple.com', '2019-02-21', {
    fetchImpl,
    retryDelayMs: 0,
  });

  assert.equal(result.snapshot.candidate, 'apple.com');
  assert.equal(result.snapshot.timestamp, '20190221150000');
});

test('searchCdxForClosestSnapshot retries transient CDX failures before succeeding', async () => {
  const attemptsByQuery = new Map();
  const fetchImpl = async (url) => {
    const searchUrl = new URL(url);
    const candidate = searchUrl.searchParams.get('url');
    const direction = searchUrl.searchParams.has('to') ? 'before' : 'after';
    const key = `${candidate}:${direction}`;
    const attempts = (attemptsByQuery.get(key) || 0) + 1;
    attemptsByQuery.set(key, attempts);

    if (key === 'apple.com:before' && attempts === 1) {
      return {
        ok: false,
        status: 503,
        text: async () => '<html><body><h1>503 Service Unavailable</h1></body></html>',
      };
    }

    return {
      ok: true,
      text: async () => JSON.stringify([
        ['timestamp', 'original', 'statuscode', 'mimetype', 'digest'],
        ['20190221110000', `https://${candidate}/`, '200', 'text/html', `${candidate}-${direction}`],
      ]),
    };
  };

  const result = await searchCdxForClosestSnapshot('apple.com', '2019-02-21', {
    fetchImpl,
    retryAttempts: 2,
    retryDelayMs: 0,
  });

  assert.equal(attemptsByQuery.get('apple.com:before'), 2);
  assert.equal(result.snapshot.timestamp, '20190221110000');
});

test('searchCdxForClosestSnapshot falls back to availability when CDX has no usable response', async () => {
  const fetchImpl = async (url) => {
    const searchUrl = new URL(url);

    if (searchUrl.hostname === 'archive.org') {
      return {
        ok: true,
        text: async () => JSON.stringify({
          archived_snapshots: {
            closest: {
              available: true,
              timestamp: '20190221125121',
              url: 'https://web.archive.org/web/20190221125121/https://www.apple.com/',
            },
          },
        }),
      };
    }

    return {
      ok: false,
      status: 503,
      text: async () => '<html><body><h1>503 Service Unavailable</h1></body></html>',
    };
  };

  const result = await searchCdxForClosestSnapshot('apple.com', '2019-02-21', {
    fetchImpl,
    retryDelayMs: 0,
  });

  assert.equal(result.snapshot.candidate, 'apple.com');
  assert.equal(result.snapshot.timestamp, '20190221125121');
  assert.equal(result.snapshot.replayUrl, 'https://web.archive.org/web/20190221125121if_/https://www.apple.com/');
});

test('searchAvailabilityForClosestSnapshot returns a closest snapshot without CDX queries', async () => {
  const requestedUrls = [];
  const fetchImpl = async (url) => {
    requestedUrls.push(url);

    return {
      ok: true,
      text: async () => JSON.stringify({
        archived_snapshots: {
          closest: {
            available: true,
            status: '200',
            timestamp: '20060621085824',
            url: 'https://web.archive.org/web/20060621085824/http://www.apple.com/',
          },
        },
      }),
    };
  };

  const result = await searchAvailabilityForClosestSnapshot('apple.com', '2006-06-21', {
    fetchImpl,
  });

  assert.equal(requestedUrls.length, 1);
  assert.match(requestedUrls[0], /archive\.org\/wayback\/available/);
  assert.equal(result.snapshot.timestamp, '20060621085824');
  assert.equal(result.snapshot.replayUrl, 'https://web.archive.org/web/20060621085824if_/http://www.apple.com/');
  assert.deepEqual(result.alternates, []);
});

test('searchAvailabilityForClosestSnapshot tries www fallback candidates', async () => {
  const requestedUrls = [];
  const fetchImpl = async (url) => {
    requestedUrls.push(url);
    const requestUrl = new URL(url);
    const targetDomain = requestUrl.searchParams.get('url');

    return {
      ok: true,
      text: async () => JSON.stringify({
        archived_snapshots: targetDomain === 'www.apple.com'
          ? {
            closest: {
              available: true,
              status: '200',
              timestamp: '20000621102030',
              url: 'https://web.archive.org/web/20000621102030/http://www.apple.com/',
            },
          }
          : {},
      }),
    };
  };

  const result = await searchAvailabilityForClosestSnapshot('apple.com', '2000-06-21', {
    fetchImpl,
  });

  assert.equal(requestedUrls.length, 4);
  assert.match(requestedUrls[0], /url=apple\.com/);
  assert.match(requestedUrls[1], /url=http%3A%2F%2Fapple\.com%2F/);
  assert.match(requestedUrls[2], /url=https%3A%2F%2Fapple\.com%2F/);
  assert.match(requestedUrls[3], /url=www\.apple\.com/);
  assert.equal(result.snapshot.candidate, 'www.apple.com');
  assert.equal(result.snapshot.timestamp, '20000621102030');
});

test('searchCdxForClosestSnapshot treats a successful empty availability response as no captures', async () => {
  const fetchImpl = async (url) => {
    const searchUrl = new URL(url);

    if (searchUrl.hostname === 'archive.org') {
      return {
        ok: true,
        text: async () => JSON.stringify({
          archived_snapshots: {},
        }),
      };
    }

    return {
      ok: false,
      status: 503,
      text: async () => '<html><body><h1>503 Service Unavailable</h1></body></html>',
    };
  };

  const result = await searchCdxForClosestSnapshot('unknown.example', '2019-02-21', {
    fetchImpl,
    retryDelayMs: 0,
  });

  assert.equal(result.snapshot, null);
});

test('searchCdxForClosestSnapshot treats empty CDX bodies as no captures instead of service failure', async () => {
  const fetchImpl = async (url) => {
    const searchUrl = new URL(url);

    if (searchUrl.hostname === 'archive.org') {
      return {
        ok: true,
        text: async () => JSON.stringify({
          archived_snapshots: {},
        }),
      };
    }

    return {
      ok: true,
      text: async () => '',
    };
  };

  const result = await searchCdxForClosestSnapshot('unknown.example', '2019-02-21', { fetchImpl });

  assert.equal(result.snapshot, null);
});

test('searchCdxForClosestSnapshot returns a validation error for invalid domains', async () => {
  await assert.rejects(
    () => searchCdxForClosestSnapshot('localhost', '2019-02-21'),
    (error) => error.statusCode === 400 && error.code === 'InvalidDomain',
  );
});
