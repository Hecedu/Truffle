const {
  CdxQueryError,
  buildDomainCandidates,
  fetchCandidateSnapshotsForDirection,
  normalizeDomain,
  parseRequestedDate,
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
    const direction = params.direction === 'after' ? 'after' : 'before';

    if (!normalizedDomain || !normalizedDomain.includes('.')) {
      throw new CdxQueryError('Pick a company or enter a full domain to continue.', 400, 'InvalidDomain');
    }

    if (!requestedDate) {
      throw new CdxQueryError('Pick a valid calendar date.', 400, 'InvalidArchiveDate');
    }

    if (!candidate || !buildDomainCandidates(normalizedDomain).includes(candidate)) {
      throw new CdxQueryError('Pick a valid Wayback search candidate.', 400, 'InvalidCandidate');
    }

    const snapshots = await fetchCandidateSnapshotsForDirection(candidate, requestedDate, direction, {
      limit: 3,
      retryAttempts: 1,
      retryDelayMs: 0,
      timeoutMs: 3500,
    });

    return json(200, {
      candidate,
      direction,
      snapshots,
    });
  } catch (error) {
    const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
    const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

    console.error('wayback-cdx-direction failed', {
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
