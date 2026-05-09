const { CdxQueryError, searchAvailabilityForClosestSnapshot } = require('../../server/cdx');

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
    const result = await searchAvailabilityForClosestSnapshot(params.domain, params.date, {
      retryAttempts: 1,
      timeoutMs: 6000,
    });

    return json(200, result);
  } catch (error) {
    const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
    const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

    console.error('wayback-availability failed', {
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
