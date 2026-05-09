const {
  CdxQueryError,
  buildBestEffortSnapshot,
  buildDomainCandidates,
  dedupeSnapshots,
  fetchCandidateSnapshots,
  normalizeDomain,
  parseRequestedDate,
  rankSnapshots,
} = require('../../server/cdx');

function json(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(payload),
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return json(405, {
      error: 'MethodNotAllowed',
      message: 'Only GET is supported.',
    });
  }

  try {
    const params = event.queryStringParameters || {};
    const normalizedDomain = normalizeDomain(params.domain);
    const requestedDate = parseRequestedDate(params.date);
    const candidate = normalizeDomain(params.candidate);

    if (!normalizedDomain || !normalizedDomain.includes('.')) {
      throw new CdxQueryError('Pick a company or enter a full domain to continue.', 400, 'InvalidDomain');
    }

    if (!requestedDate) {
      throw new CdxQueryError('Pick a valid calendar date.', 400, 'InvalidArchiveDate');
    }

    const candidates = buildDomainCandidates(normalizedDomain);

    if (!candidate || !candidates.includes(candidate)) {
      throw new CdxQueryError('Pick a valid Wayback search candidate.', 400, 'InvalidCandidate');
    }

    const result = await fetchCandidateSnapshots(candidate, requestedDate, {
      limit: 5,
      retryAttempts: 1,
      retryDelayMs: 0,
      timeoutMs: 4500,
    });

    if (!result.hadSuccessfulResponse) {
      return json(200, {
        alternates: [],
        candidate,
        candidates,
        requestedDate: requestedDate.isoDate,
        requestedDateLabel: requestedDate.label,
        searchedDomain: normalizedDomain,
        snapshot: buildBestEffortSnapshot(candidate, requestedDate),
      });
    }

    const rankedSnapshots = rankSnapshots(dedupeSnapshots(result.snapshots), requestedDate, candidates);

    return json(200, {
      alternates: rankedSnapshots.slice(1, 6),
      candidate,
      candidates,
      requestedDate: requestedDate.isoDate,
      requestedDateLabel: requestedDate.label,
      searchedDomain: normalizedDomain,
      snapshot: rankedSnapshots[0] || null,
    });
  } catch (error) {
    const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
    const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

    console.error('wayback-cdx failed', {
      code,
      message,
      statusCode,
      upstreamStatus: error && error.upstreamStatus,
    });

    return json(statusCode, {
      error: code,
      message,
    });
  }
};
