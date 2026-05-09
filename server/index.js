const fs = require('fs');
const http = require('http');
const path = require('path');

const {
  CdxQueryError,
  buildDomainCandidates,
  buildBestEffortSnapshot,
  dedupeSnapshots,
  fetchCandidateSnapshots,
  fetchCandidateSnapshotsForDirection,
  normalizeDomain,
  parseRequestedDate,
  rankSnapshots,
  searchAvailabilityForClosestSnapshot,
  searchCdxForClosestSnapshot,
} = require('./cdx');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);
const BUILD_DIR = path.resolve(__dirname, '..', 'build');

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(body);
}

function getSafeAssetPath(requestPath) {
  const normalizedPath = requestPath === '/' ? '/index.html' : requestPath;
  const targetPath = path.resolve(BUILD_DIR, `.${normalizedPath}`);

  if (!targetPath.startsWith(BUILD_DIR)) {
    return null;
  }

  return targetPath;
}

function serveStaticAsset(requestPath, response) {
  const targetPath = getSafeAssetPath(requestPath);

  if (!targetPath || !fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    return false;
  }

  const extension = path.extname(targetPath).toLowerCase();

  response.writeHead(200, {
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
  });

  fs.createReadStream(targetPath).pipe(response);
  return true;
}

function serveIndexHtml(response) {
  const indexPath = path.join(BUILD_DIR, 'index.html');

  if (!fs.existsSync(indexPath)) {
    sendJson(response, 404, {
      error: 'BuildNotFound',
      message: 'The production build is missing. Run "npm run build" before serving the app from the backend.',
    });
    return;
  }

  response.writeHead(200, {
    'Content-Type': MIME_TYPES['.html'],
  });

  fs.createReadStream(indexPath).pipe(response);
}

async function handleApiRequest(request, response, url) {
  if (request.method === 'GET' && url.pathname === '/api/health') {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/wayback/search') {
    try {
      const result = await searchCdxForClosestSnapshot(
        url.searchParams.get('domain'),
        url.searchParams.get('date'),
      );

      sendJson(response, 200, result);
    } catch (error) {
      const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
      const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

      sendJson(response, statusCode, {
        error: code,
        message,
      });
    }

    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/wayback/availability') {
    try {
      const result = await searchAvailabilityForClosestSnapshot(
        url.searchParams.get('domain'),
        url.searchParams.get('date'),
      );

      sendJson(response, 200, result);
    } catch (error) {
      const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
      const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

      sendJson(response, statusCode, {
        error: code,
        message,
      });
    }

    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/wayback/cdx') {
    try {
      const normalizedDomain = normalizeDomain(url.searchParams.get('domain'));
      const requestedDate = parseRequestedDate(url.searchParams.get('date'));
      const candidate = normalizeDomain(url.searchParams.get('candidate'));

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
        timeoutMs: 12000,
      });

      if (!result.hadSuccessfulResponse) {
        sendJson(response, 200, {
          alternates: [],
          candidate,
          candidates,
          requestedDate: requestedDate.isoDate,
          requestedDateLabel: requestedDate.label,
          searchedDomain: normalizedDomain,
          snapshot: buildBestEffortSnapshot(candidate, requestedDate),
        });
        return;
      }

      const rankedSnapshots = rankSnapshots(dedupeSnapshots(result.snapshots), requestedDate, candidates);

      sendJson(response, 200, {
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

      sendJson(response, statusCode, {
        error: code,
        message,
      });
    }

    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/wayback/cdx-direction') {
    try {
      const normalizedDomain = normalizeDomain(url.searchParams.get('domain'));
      const requestedDate = parseRequestedDate(url.searchParams.get('date'));
      const candidate = normalizeDomain(url.searchParams.get('candidate'));
      const direction = url.searchParams.get('direction') === 'after' ? 'after' : 'before';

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

      sendJson(response, 200, {
        candidate,
        direction,
        snapshots,
      });
    } catch (error) {
      const statusCode = error instanceof CdxQueryError ? error.statusCode : 500;
      const code = error instanceof CdxQueryError ? error.code : 'UnexpectedError';
      const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

      sendJson(response, statusCode, {
        error: code,
        message,
      });
    }

    return;
  }

  sendJson(response, 404, {
    error: 'NotFound',
    message: 'The requested API endpoint does not exist.',
  });
}

const server = http.createServer(async (request, response) => {
  if (!request.url || !request.headers.host) {
    sendJson(response, 400, {
      error: 'InvalidRequest',
      message: 'The request URL is invalid.',
    });
    return;
  }

  const url = new URL(request.url, `http://${request.headers.host}`);

  if (url.pathname.startsWith('/api/')) {
    await handleApiRequest(request, response, url);
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405);
    response.end();
    return;
  }

  if (serveStaticAsset(url.pathname, response)) {
    return;
  }

  serveIndexHtml(response);
});

server.listen(PORT, HOST, () => {
  console.log(`Truffle backend listening on http://${HOST}:${PORT}`);
});
