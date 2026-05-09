const { CdxQueryError, searchCdxForClosestSnapshot } = require('../../server/cdx');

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
    const result = await searchCdxForClosestSnapshot(params.domain, params.date, {
      limit: 5,
      retryAttempts: 2,
      retryDelayMs: 250,
      timeoutMs: 9000,
    });

    return json(200, result);
  } catch (error) {
    const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
    const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

    console.error('wayback-search failed', {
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
