# Wayback API

Truffle searches the Wayback Machine through small API steps that the browser orchestrates. This shape exists because the production host uses Netlify Functions, where long CDX searches can exceed the function timeout. The client first asks Wayback availability for a closest snapshot, then falls back to short CDX direction requests, and finally builds a direct replay URL if Wayback metadata is unavailable.

The older `GET /api/wayback/search` route still exists for compatibility, but the app uses the split endpoints documented below.

## Runtime Shape

Local development:

```sh
npm start
```

This starts:

| Process | Command | Purpose |
| --- | --- | --- |
| React dev server | `npm run start:web` | Serves the frontend. |
| Node API server | `npm run start:api` | Serves `/api/*` on `127.0.0.1:3001`. |

Production:

| File | Purpose |
| --- | --- |
| `netlify.toml` | Builds the React app, publishes `build`, and rewrites `/api/*` routes to Netlify Functions. |
| `netlify/functions/wayback-availability.js` | Handles availability lookup. |
| `netlify/functions/wayback-cdx-direction.js` | Handles one CDX candidate and one direction. |
| `netlify/functions/wayback-cdx.js` | Compatibility CDX route. |
| `netlify/functions/wayback-search.js` | Compatibility combined search route. |
| `netlify/functions/health.js` | Health check. |

## Client Search Flow

Frontend code calls `searchWaybackForDate` in `src/lib/wayback.ts`.

```ts
const result = await searchWaybackForDate(
  'apple.com',
  { day: '21', month: '06', year: '2000' },
  fetch,
  (progress) => {
    console.log(progress.step, progress.detail);
  },
);
```

The helper performs this sequence:

1. Normalize the user input domain.
2. Validate the date and convert it to noon UTC.
3. Call `GET /api/wayback/availability`.
4. If availability returns a snapshot, use it immediately.
5. If availability has no snapshot, build domain candidates like `apple.com` and `www.apple.com`.
6. For each candidate, call `GET /api/wayback/cdx-direction` once for `before` and once for `after`.
7. Rank any returned snapshots in the browser.
8. If metadata requests fail or return no captures, build a best-effort direct replay URL.

The loading screen is driven by progress events from this helper, not by a timer.

Progress steps:

| Step | Meaning |
| --- | --- |
| `prepare` | Domain and date are being prepared. |
| `availability` | The client is calling `/api/wayback/availability`. |
| `availability-hit` | Availability returned a usable snapshot. |
| `cdx-before` | The client is calling CDX for captures before the requested date. |
| `cdx-after` | The client is calling CDX for captures after the requested date. |
| `cdx-hit` | A CDX direction request returned captures. |
| `best-effort` | Metadata did not produce a capture, so the client is using a direct replay URL. |
| `complete` | The app is opening the archive preview. |

## Public Endpoints

### `GET /api/health`

Returns a health check response.

```json
{
  "ok": true
}
```

### `GET /api/wayback/availability`

Looks up the closest Wayback snapshot through the availability API.

Query parameters:

| Name | Required | Format | Description |
| --- | --- | --- | --- |
| `domain` | Yes | Domain or URL-like string | The site to search. |
| `date` | Yes | `YYYY-MM-DD` | Calendar date to search around. |

Example:

```sh
curl "http://127.0.0.1:3001/api/wayback/availability?domain=apple.com&date=2000-06-21"
```

Behavior:

- Normalizes the domain.
- Builds candidates such as `apple.com` and `www.apple.com`.
- For each candidate, checks URL forms like `candidate`, `http://candidate/`, and `https://candidate/`.
- Returns the first available snapshot.
- Returns `snapshot: null` if availability responds but has no closest snapshot.

Successful response:

```json
{
  "alternates": [],
  "candidates": ["apple.com", "www.apple.com"],
  "requestedDate": "2000-06-21",
  "requestedDateLabel": "Jun 21, 2000",
  "searchedDomain": "apple.com",
  "snapshot": {
    "candidate": "www.apple.com",
    "digest": "",
    "mimetype": "",
    "original": "https://web.archive.org/web/20000621102030/http://www.apple.com/",
    "replayUrl": "https://web.archive.org/web/20000621102030if_/http://www.apple.com/",
    "statuscode": "200",
    "timestamp": "20000621102030"
  }
}
```

### `GET /api/wayback/cdx-direction`

Runs exactly one CDX query for one candidate and one direction. This is the endpoint the client uses after availability misses.

Query parameters:

| Name | Required | Format | Description |
| --- | --- | --- | --- |
| `domain` | Yes | Domain | The normalized search domain. |
| `date` | Yes | `YYYY-MM-DD` | Calendar date to search around. |
| `candidate` | Yes | Domain | One candidate from `domain` candidates, such as `apple.com` or `www.apple.com`. |
| `direction` | Yes | `before` or `after` | Whether CDX should search before or after the requested timestamp. |

Example:

```sh
curl "http://127.0.0.1:3001/api/wayback/cdx-direction?domain=apple.com&date=2000-06-21&candidate=apple.com&direction=before"
```

Response:

```json
{
  "candidate": "apple.com",
  "direction": "before",
  "snapshots": [
    {
      "candidate": "apple.com",
      "digest": "ABC123",
      "mimetype": "text/html",
      "original": "http://apple.com/",
      "replayUrl": "https://web.archive.org/web/20000620010101if_/http://apple.com/",
      "statuscode": "200",
      "timestamp": "20000620010101"
    }
  ]
}
```

Netlify settings for this endpoint are intentionally strict:

| Setting | Value |
| --- | --- |
| CDX limit | `3` |
| Retry attempts | `1` |
| Retry delay | `0ms` |
| Timeout | `3500ms` |

The client treats timeout or service errors from this endpoint as misses and continues through the remaining direction/candidate requests.

### Compatibility: `GET /api/wayback/search`

Runs a combined search path on the server. This route remains available for compatibility and local debugging, but the frontend no longer depends on it in production.

### Compatibility: `GET /api/wayback/cdx`

Runs a combined CDX query for one candidate. This route remains available for compatibility, but the frontend uses `cdx-direction` instead to avoid long function invocations.

## Domain And Date Handling

Domain normalization removes:

- `http://` or `https://`
- leading slashes
- paths
- ports

Then the value is lowercased.

Candidate generation:

| Input | Candidates |
| --- | --- |
| `apple.com` | `apple.com`, `www.apple.com` |
| `www.apple.com` | `www.apple.com`, `apple.com` |
| `https://Apple.com/store?x=1` | `apple.com`, `www.apple.com` |

The requested date is converted to noon UTC. For example:

```text
2000-06-21 -> 20000621120000
```

## CDX Query Details

CDX requests use:

| Parameter | Value |
| --- | --- |
| `output` | `json` |
| `fl` | `timestamp,original,statuscode,mimetype,digest` |
| `collapse` | `digest` |
| `filter` | `statuscode:200` |

For `before` queries:

| Parameter | Value |
| --- | --- |
| `limit` | negative limit, such as `-3` |
| `fastLatest` | `true` |
| `to` | requested Wayback timestamp |

For `after` queries:

| Parameter | Value |
| --- | --- |
| `limit` | positive limit, such as `3` |
| `from` | requested Wayback timestamp |

## Ranking And Fallbacks

The client ranks snapshots by:

1. Absolute time distance from the requested date at noon UTC.
2. Candidate order.
3. Timestamp order.

Snapshots are deduplicated by `timestamp` plus `original`.

If no metadata endpoint returns a usable snapshot, the client builds a best-effort replay URL:

```text
https://web.archive.org/web/<requestedTimestamp>if_/http://<candidate>/
```

For example:

```text
https://web.archive.org/web/20000621120000if_/http://apple.com/
```

This lets Wayback perform its own closest-capture resolution in the replay layer.

## Error Responses

Standard error response:

```json
{
  "error": "InvalidArchiveDate",
  "message": "Pick a valid calendar date."
}
```

Common errors:

| Status | Error | Meaning |
| --- | --- | --- |
| `400` | `InvalidDomain` | `domain` is empty or does not contain a dot after normalization. |
| `400` | `InvalidArchiveDate` | `date` is missing, incorrectly formatted, or not a real calendar date. |
| `400` | `InvalidCandidate` | `candidate` is not one of the expected normalized domain candidates. |
| `404` | `NotFound` | The requested `/api/*` route does not exist. |
| `503` | `WaybackTimeout` | An upstream Wayback request timed out. |
| `503` | `WaybackUpstreamError` | Wayback returned a retryable upstream error. |
| `503` | `WaybackServiceUnavailable` | Wayback did not return a successful response. |
| `500` | `UnexpectedError` | An unexpected server error occurred. |

In the browser search flow, many `503` responses from CDX direction requests are treated as misses so the client can continue or fall back to a direct replay URL.
