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

  return json(200, { ok: true });
};
