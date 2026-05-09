const DEFAULT_CDX_ENDPOINT = 'https://web.archive.org/cdx/search/cdx';
const DEFAULT_AVAILABILITY_ENDPOINT = 'https://archive.org/wayback/available';
const DEFAULT_RESULTS_PER_SIDE = 10;
const DEFAULT_RETRY_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 750;
const DEFAULT_TIMEOUT_MS = 45000;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

class CdxQueryError extends Error {
  constructor(message, statusCode = 503, code = 'WaybackServiceUnavailable', details = {}) {
    super(message);
    this.name = 'CdxQueryError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = details.retryable ?? (statusCode === 429 || statusCode >= 500);
    this.upstreamStatus = details.upstreamStatus;
  }
}

function normalizeDomain(value) {
  return String(value || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^\/+/, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .toLowerCase();
}

function buildDomainCandidates(domain) {
  const normalized = normalizeDomain(domain);

  if (!normalized) {
    return [];
  }

  const candidates = normalized.startsWith('www.')
    ? [normalized, normalized.slice(4)]
    : [normalized, `www.${normalized}`];

  return Array.from(new Set(candidates.filter(Boolean)));
}

function parseRequestedDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!match) {
    return null;
  }

  const [, yearString, monthString, dayString] = match;
  const year = Number(yearString);
  const month = Number(monthString);
  const day = Number(dayString);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }

  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    return null;
  }

  return {
    day: dayString,
    isoDate: `${yearString}-${monthString}-${dayString}`,
    label: `${MONTH_LABELS[month - 1]} ${day}, ${year}`,
    month: monthString,
    requestedAt: Date.UTC(year, month - 1, day, 12, 0, 0),
    waybackTimestamp: `${yearString}${monthString}${dayString}120000`,
    year: yearString,
  };
}

function parseWaybackTimestamp(value) {
  const match = String(value || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);

  if (!match) {
    return Number.POSITIVE_INFINITY;
  }

  const [, year, month, day, hour, minute, second] = match;

  return Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
}

function buildReplayUrl(timestamp, original) {
  const originalUrl = String(original || '');
  const replayTarget = /^https?:\/\//i.test(originalUrl) ? originalUrl : `http://${originalUrl}`;

  return `https://web.archive.org/web/${timestamp}if_/${replayTarget}`;
}

function buildReplayUrlFromAvailabilityUrl(timestamp, snapshotUrl) {
  const match = String(snapshotUrl || '').match(/^https?:\/\/web\.archive\.org\/web\/\d+\/(.+)$/i);

  if (!match || !match[1]) {
    return snapshotUrl;
  }

  return buildReplayUrl(timestamp, match[1].replace(/^\/+/, ''));
}

function buildCdxQueryUrl(endpoint, { candidate, requestedDate, direction, limit = DEFAULT_RESULTS_PER_SIDE }) {
  const url = new URL(endpoint);

  url.searchParams.set('url', candidate);
  url.searchParams.set('output', 'json');
  url.searchParams.set('fl', 'timestamp,original,statuscode,mimetype,digest');
  url.searchParams.set('collapse', 'digest');
  url.searchParams.append('filter', 'statuscode:200');
  url.searchParams.set('limit', direction === 'before' ? `-${limit}` : `${limit}`);

  if (direction === 'before') {
    url.searchParams.set('fastLatest', 'true');
    url.searchParams.set('to', requestedDate.waybackTimestamp);
  } else {
    url.searchParams.set('from', requestedDate.waybackTimestamp);
  }

  return url.toString();
}

function parseCdxJson(payload, candidate) {
  if (!Array.isArray(payload) || payload.length === 0 || !Array.isArray(payload[0])) {
    return [];
  }

  const [header, ...rows] = payload;

  return rows
    .filter((row) => Array.isArray(row) && row.length >= header.length)
    .map((row) => {
      const record = {};

      for (let index = 0; index < header.length; index += 1) {
        record[header[index]] = row[index];
      }

      return record;
    })
    .filter((record) => record.timestamp && record.original)
    .map((record) => ({
      candidate,
      digest: record.digest || '',
      mimetype: record.mimetype || '',
      original: record.original,
      replayUrl: buildReplayUrl(record.timestamp, record.original),
      statuscode: record.statuscode || '',
      timestamp: record.timestamp,
    }));
}

function delay(ms) {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(error) {
  if (error instanceof CdxQueryError) {
    return error.retryable;
  }

  return true;
}

function buildRetryDelayMs(baseDelayMs, attemptIndex) {
  return baseDelayMs * (2 ** attemptIndex);
}

async function fetchJsonOnce(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'Truffle Wayback client/0.1',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new CdxQueryError(`Wayback request failed with status ${response.status}.`, 503, 'WaybackUpstreamError', {
        retryable: response.status === 429 || response.status >= 500,
        upstreamStatus: response.status,
      });
    }

    if (typeof response.text === 'function') {
      const body = await response.text();

      if (!body.trim()) {
        return [];
      }

      try {
        return JSON.parse(body);
      } catch (_) {
        throw new CdxQueryError('Wayback returned an invalid JSON response.', 503, 'WaybackMalformedResponse', {
          retryable: true,
        });
      }
    }

    return await response.json();
  } catch (error) {
    if (error instanceof CdxQueryError) {
      throw error;
    }

    if (error && error.name === 'AbortError') {
      throw new CdxQueryError('Wayback request timed out.', 503, 'WaybackTimeout', {
        retryable: true,
      });
    }

    throw new CdxQueryError('Wayback request failed.', 503, 'WaybackRequestFailed', {
      retryable: true,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchJson(url, fetchImpl, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryAttempts = options.retryAttempts ?? DEFAULT_RETRY_ATTEMPTS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  let lastError;

  for (let attemptIndex = 0; attemptIndex < retryAttempts; attemptIndex += 1) {
    try {
      return await fetchJsonOnce(url, fetchImpl, timeoutMs);
    } catch (error) {
      lastError = error;

      if (attemptIndex >= retryAttempts - 1 || !isRetryableError(error)) {
        throw error;
      }

      await delay(buildRetryDelayMs(retryDelayMs, attemptIndex));
    }
  }

  throw lastError;
}

async function fetchCandidateSnapshots(candidate, requestedDate, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const endpoint = options.endpoint || DEFAULT_CDX_ENDPOINT;
  const requestOptions = {
    retryAttempts: options.retryAttempts ?? DEFAULT_RETRY_ATTEMPTS,
    retryDelayMs: options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  const limit = options.limit || DEFAULT_RESULTS_PER_SIDE;

  const results = await Promise.allSettled([
    fetchJson(
      buildCdxQueryUrl(endpoint, { candidate, requestedDate, direction: 'before', limit }),
      fetchImpl,
      requestOptions,
    ),
    fetchJson(
      buildCdxQueryUrl(endpoint, { candidate, requestedDate, direction: 'after', limit }),
      fetchImpl,
      requestOptions,
    ),
  ]);

  const snapshots = [];
  let hadSuccessfulResponse = false;
  const failures = [];

  for (const result of results) {
    if (result.status === 'fulfilled') {
      hadSuccessfulResponse = true;
      snapshots.push(...parseCdxJson(result.value, candidate));
    } else {
      failures.push(result.reason);
    }
  }

  return {
    failures,
    hadSuccessfulResponse,
    snapshots,
  };
}

async function fetchCandidateSnapshotsForDirection(candidate, requestedDate, direction, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const endpoint = options.endpoint || DEFAULT_CDX_ENDPOINT;
  const requestOptions = {
    retryAttempts: options.retryAttempts ?? DEFAULT_RETRY_ATTEMPTS,
    retryDelayMs: options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  const limit = options.limit || DEFAULT_RESULTS_PER_SIDE;
  const payload = await fetchJson(
    buildCdxQueryUrl(endpoint, { candidate, requestedDate, direction, limit }),
    fetchImpl,
    requestOptions,
  );

  return parseCdxJson(payload, candidate);
}

function dedupeSnapshots(snapshots) {
  const seen = new Set();

  return snapshots.filter((snapshot) => {
    const key = `${snapshot.timestamp} ${snapshot.original}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function rankSnapshots(snapshots, requestedDate, candidates) {
  const candidateOrder = new Map(candidates.map((candidate, index) => [candidate, index]));

  return [...snapshots].sort((left, right) => {
    const leftDistance = Math.abs(parseWaybackTimestamp(left.timestamp) - requestedDate.requestedAt);
    const rightDistance = Math.abs(parseWaybackTimestamp(right.timestamp) - requestedDate.requestedAt);

    if (leftDistance !== rightDistance) {
      return leftDistance - rightDistance;
    }

    const leftCandidate = candidateOrder.get(left.candidate) ?? Number.POSITIVE_INFINITY;
    const rightCandidate = candidateOrder.get(right.candidate) ?? Number.POSITIVE_INFINITY;

    if (leftCandidate !== rightCandidate) {
      return leftCandidate - rightCandidate;
    }

    return left.timestamp.localeCompare(right.timestamp);
  });
}

async function fetchAvailabilitySnapshot(domain, requestedDate, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const endpoint = options.availabilityEndpoint || DEFAULT_AVAILABILITY_ENDPOINT;
  const requestOptions = {
    retryAttempts: options.retryAttempts ?? DEFAULT_RETRY_ATTEMPTS,
    retryDelayMs: options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  const url = new URL(endpoint);

  url.searchParams.set('url', domain);
  url.searchParams.set('timestamp', requestedDate.waybackTimestamp);

  const payload = await fetchJson(url.toString(), fetchImpl, requestOptions);
  const closest = payload && payload.archived_snapshots && payload.archived_snapshots.closest;

  if (!closest || !closest.available || !closest.timestamp || !closest.url) {
    return null;
  }

  return {
    candidate: normalizeDomain(domain),
    digest: '',
    mimetype: '',
    original: closest.url,
    replayUrl: buildReplayUrlFromAvailabilityUrl(closest.timestamp, closest.url),
    statuscode: closest.status || '',
    timestamp: closest.timestamp,
  };
}

function buildAvailabilityTargets(candidate) {
  return [
    candidate,
    `http://${candidate}/`,
    `https://${candidate}/`,
  ];
}

function buildBestEffortSnapshot(candidate, requestedDate) {
  const original = `http://${candidate}/`;

  return {
    candidate,
    digest: '',
    mimetype: '',
    original,
    replayUrl: buildReplayUrl(requestedDate.waybackTimestamp, original),
    statuscode: '',
    timestamp: requestedDate.waybackTimestamp,
  };
}

async function searchCdxForClosestSnapshot(domain, date, options = {}) {
  const normalizedDomain = normalizeDomain(domain);
  const requestedDate = parseRequestedDate(date);

  if (!normalizedDomain || !normalizedDomain.includes('.')) {
    throw new CdxQueryError('Pick a company or enter a full domain to continue.', 400, 'InvalidDomain');
  }

  if (!requestedDate) {
    throw new CdxQueryError('Pick a valid calendar date.', 400, 'InvalidArchiveDate');
  }

  const candidates = buildDomainCandidates(normalizedDomain);
  const successfulSnapshots = [];
  let hadSuccessfulResponse = false;
  const failures = [];

  for (const candidate of candidates) {
    const result = await fetchCandidateSnapshots(candidate, requestedDate, options);

    if (result.hadSuccessfulResponse) {
      hadSuccessfulResponse = true;
      successfulSnapshots.push(...result.snapshots);
    }

    failures.push(...result.failures);

    if (result.snapshots.length > 0) {
      break;
    }
  }

  if (!successfulSnapshots.length) {
    let fallbackHadSuccessfulResponse = false;
    const fallbackSnapshot = await fetchAvailabilitySnapshot(normalizedDomain, requestedDate, options)
      .then((snapshot) => {
        fallbackHadSuccessfulResponse = true;
        return snapshot;
      })
      .catch((error) => {
        failures.push(error);
        return null;
      });

    if (fallbackSnapshot) {
      successfulSnapshots.push(fallbackSnapshot);
      hadSuccessfulResponse = true;
    } else if (fallbackHadSuccessfulResponse) {
      hadSuccessfulResponse = true;
    }
  }

  if (!hadSuccessfulResponse) {
    successfulSnapshots.push(buildBestEffortSnapshot(candidates[0], requestedDate));
  }

  const rankedSnapshots = rankSnapshots(dedupeSnapshots(successfulSnapshots), requestedDate, candidates);

  return {
    alternates: rankedSnapshots.slice(1, 6),
    candidates,
    requestedDate: requestedDate.isoDate,
    requestedDateLabel: requestedDate.label,
    searchedDomain: normalizedDomain,
    snapshot: rankedSnapshots[0] || null,
  };
}

async function searchAvailabilityForClosestSnapshot(domain, date, options = {}) {
  const normalizedDomain = normalizeDomain(domain);
  const requestedDate = parseRequestedDate(date);

  if (!normalizedDomain || !normalizedDomain.includes('.')) {
    throw new CdxQueryError('Pick a company or enter a full domain to continue.', 400, 'InvalidDomain');
  }

  if (!requestedDate) {
    throw new CdxQueryError('Pick a valid calendar date.', 400, 'InvalidArchiveDate');
  }

  const candidates = buildDomainCandidates(normalizedDomain);
  let snapshot = null;

  for (const candidate of candidates) {
    for (const target of buildAvailabilityTargets(candidate)) {
      snapshot = await fetchAvailabilitySnapshot(target, requestedDate, options);

      if (snapshot) {
        snapshot.candidate = candidate;
        break;
      }
    }

    if (snapshot) {
      break;
    }
  }

  return {
    alternates: [],
    candidates,
    requestedDate: requestedDate.isoDate,
    requestedDateLabel: requestedDate.label,
    searchedDomain: normalizedDomain,
    snapshot,
  };
}

module.exports = {
  CdxQueryError,
  DEFAULT_AVAILABILITY_ENDPOINT,
  DEFAULT_CDX_ENDPOINT,
  DEFAULT_RETRY_ATTEMPTS,
  DEFAULT_TIMEOUT_MS,
  buildCdxQueryUrl,
  buildDomainCandidates,
  buildReplayUrl,
  buildReplayUrlFromAvailabilityUrl,
  dedupeSnapshots,
  fetchAvailabilitySnapshot,
  buildAvailabilityTargets,
  buildBestEffortSnapshot,
  fetchCandidateSnapshots,
  fetchCandidateSnapshotsForDirection,
  normalizeDomain,
  parseCdxJson,
  parseRequestedDate,
  rankSnapshots,
  searchAvailabilityForClosestSnapshot,
  searchCdxForClosestSnapshot,
};
