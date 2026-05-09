export type DateParts = {
  day: string;
  month: string;
  year: string;
};

type RequestedArchiveDate = {
  isoDate: string;
  label: string;
  requestedAt: number;
  waybackTimestamp: string;
};

export type WaybackSnapshot = {
  candidate: string;
  digest?: string;
  mimetype?: string;
  original?: string;
  replayUrl: string;
  statuscode?: string;
  timestamp: string;
};

export type WaybackSearchResult = {
  alternates?: WaybackSnapshot[];
  candidate?: string;
  candidates?: string[];
  requestedDate?: string;
  requestedDateLabel?: string;
  searchedDomain?: string;
  snapshot?: WaybackSnapshot | null;
};

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export class InvalidArchiveDateError extends Error {
  constructor(message = 'Pick a valid calendar date.') {
    super(message);
    this.name = 'InvalidArchiveDateError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class WaybackServiceError extends Error {
  constructor(message = 'Wayback Machine is not responding right now. Please try again in a moment.') {
    super(message);
    this.name = 'WaybackServiceError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function normalizeDomain(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^\/+/, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .toLowerCase();
}

export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 31;
  }

  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatArchiveDateLabel({ day, month, year }: DateParts): string {
  const monthIndex = Number(month) - 1;
  const monthLabel = MONTH_LABELS[monthIndex] ?? month;

  return `${monthLabel} ${Number(day)}, ${year}`;
}

export function buildRequestedArchiveDate(parts: DateParts): RequestedArchiveDate | null {
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }

  const maxDay = getDaysInMonth(year, month);

  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    return null;
  }

  return {
    isoDate: `${parts.year}-${parts.month}-${parts.day}`,
    label: formatArchiveDateLabel(parts),
    requestedAt: Date.UTC(year, month - 1, day, 12, 0, 0),
    waybackTimestamp: `${parts.year}${parts.month}${parts.day}120000`,
  };
}

export function buildDomainCandidates(domain: string): string[] {
  const normalized = normalizeDomain(domain);

  if (!normalized) {
    return [];
  }

  const candidates = normalized.startsWith('www.')
    ? [normalized, normalized.slice(4)]
    : [normalized, `www.${normalized}`];

  return Array.from(new Set(candidates.filter(Boolean)));
}

async function readJsonSafely(response: Response): Promise<Record<string, unknown> | null> {
  try {
    return await response.json() as Record<string, unknown>;
  } catch (_) {
    return null;
  }
}

function buildSearchResult(payload: WaybackSearchResult | null): WaybackSearchResult {
  return {
    alternates: Array.isArray(payload?.alternates) ? payload?.alternates : [],
    candidate: payload?.candidate,
    candidates: Array.isArray(payload?.candidates) ? payload?.candidates : [],
    requestedDate: payload?.requestedDate,
    requestedDateLabel: payload?.requestedDateLabel,
    searchedDomain: payload?.searchedDomain,
    snapshot: payload?.snapshot ?? null,
  };
}

function parseWaybackTimestamp(value: string | undefined): number {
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

function dedupeSnapshots(snapshots: WaybackSnapshot[]): WaybackSnapshot[] {
  const seen = new Set<string>();

  return snapshots.filter((snapshot) => {
    const key = `${snapshot.timestamp} ${snapshot.original || ''}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function rankSnapshots(
  snapshots: WaybackSnapshot[],
  requestedDate: RequestedArchiveDate,
  candidates: string[],
): WaybackSnapshot[] {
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

async function fetchWaybackStep(
  endpoint: string,
  params: URLSearchParams,
  fetchImpl: typeof fetch,
): Promise<WaybackSearchResult> {
  const response = await fetchImpl(`${endpoint}?${params.toString()}`, {
    headers: {
      accept: 'application/json',
    },
  });

  const payload = await readJsonSafely(response);
  const message = typeof payload?.message === 'string' ? payload.message : undefined;
  const errorCode = typeof payload?.error === 'string' ? payload.error : undefined;

  if (!response.ok) {
    if (errorCode === 'InvalidArchiveDate') {
      throw new InvalidArchiveDateError(message);
    }

    throw new WaybackServiceError(message);
  }

  return buildSearchResult(payload as WaybackSearchResult | null);
}

export async function searchWaybackForDate(
  domain: string,
  dateParts: DateParts,
  fetchImpl: typeof fetch = fetch,
): Promise<WaybackSearchResult> {
  const requestedDate = buildRequestedArchiveDate(dateParts);

  if (!requestedDate) {
    throw new InvalidArchiveDateError();
  }

  const normalizedDomain = normalizeDomain(domain);

  if (!normalizedDomain) {
    return buildSearchResult(null);
  }

  const params = new URLSearchParams({
    date: requestedDate.isoDate,
    domain: normalizedDomain,
  });

  let hadServiceResponse = false;

  try {
    const availabilityResult = await fetchWaybackStep('/api/wayback/availability', params, fetchImpl);
    hadServiceResponse = true;

    if (availabilityResult.snapshot) {
      return availabilityResult;
    }
  } catch (error) {
    if (error instanceof InvalidArchiveDateError) {
      throw error;
    }
  }

  const candidates = buildDomainCandidates(normalizedDomain);
  const snapshots: WaybackSnapshot[] = [];

  for (const candidate of candidates) {
    const cdxParams = new URLSearchParams(params);
    cdxParams.set('candidate', candidate);

    try {
      const cdxResult = await fetchWaybackStep('/api/wayback/cdx', cdxParams, fetchImpl);
      hadServiceResponse = true;

      if (cdxResult.snapshot) {
        snapshots.push(cdxResult.snapshot, ...(cdxResult.alternates || []));
        break;
      }
    } catch (error) {
      if (error instanceof InvalidArchiveDateError) {
        throw error;
      }
    }
  }

  if (!hadServiceResponse) {
    throw new WaybackServiceError();
  }

  const rankedSnapshots = rankSnapshots(dedupeSnapshots(snapshots), requestedDate, candidates);

  return {
    alternates: rankedSnapshots.slice(1, 6),
    candidates,
    requestedDate: requestedDate.isoDate,
    requestedDateLabel: requestedDate.label,
    searchedDomain: normalizedDomain,
    snapshot: rankedSnapshots[0] || null,
  };
}

export async function findClosestSnapshotForDate(
  domain: string,
  dateParts: DateParts,
  fetchImpl: typeof fetch = fetch,
): Promise<WaybackSnapshot | null> {
  const result = await searchWaybackForDate(domain, dateParts, fetchImpl);
  return result.snapshot ?? null;
}
