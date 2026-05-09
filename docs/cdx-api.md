# CDX API

Truffle's backend exposes a small API that finds the closest Wayback Machine capture for a domain and calendar date. The public route is `GET /api/wayback/search`; internally it queries the Internet Archive CDX API and falls back to the Wayback availability API when CDX cannot provide a usable result.

## Running the API

Start the backend on `http://127.0.0.1:3001`:

```sh
npm run start:api
```

The React development server proxies API requests to this backend through the `proxy` setting in `package.json`.

## Endpoints

### `GET /api/health`

Returns a simple health check response.

```json
{
  "ok": true
}
```

### `GET /api/wayback/search`

Searches for the closest archived snapshot around a requested date.

Query parameters:

| Name | Required | Format | Description |
| --- | --- | --- | --- |
| `domain` | Yes | Domain or URL-like string | The site to search. The server strips `http://`, `https://`, paths, leading slashes, ports, and lowercases the value. |
| `date` | Yes | `YYYY-MM-DD` | Calendar date to search around. Invalid dates such as `2019-02-31` are rejected. |

Example:

```sh
curl "http://127.0.0.1:3001/api/wayback/search?domain=apple.com&date=2019-02-21"
```

Successful response:

```json
{
  "alternates": [
    {
      "candidate": "apple.com",
      "digest": "digest-2",
      "mimetype": "text/html",
      "original": "https://apple.com/",
      "replayUrl": "https://web.archive.org/web/20190222120000if_/https://apple.com/",
      "statuscode": "200",
      "timestamp": "20190222120000"
    }
  ],
  "candidates": ["apple.com", "www.apple.com"],
  "requestedDate": "2019-02-21",
  "requestedDateLabel": "Feb 21, 2019",
  "searchedDomain": "apple.com",
  "snapshot": {
    "candidate": "apple.com",
    "digest": "digest-1",
    "mimetype": "text/html",
    "original": "http://apple.com/",
    "replayUrl": "https://web.archive.org/web/20190221090000if_/http://apple.com/",
    "statuscode": "200",
    "timestamp": "20190221090000"
  }
}
```

If no captures are found but the upstream APIs responded successfully, `snapshot` is `null` and `alternates` is empty.

```json
{
  "alternates": [],
  "candidates": ["unknown.example", "www.unknown.example"],
  "requestedDate": "2019-02-21",
  "requestedDateLabel": "Feb 21, 2019",
  "searchedDomain": "unknown.example",
  "snapshot": null
}
```

Error response:

```json
{
  "error": "InvalidArchiveDate",
  "message": "Pick a valid calendar date."
}
```

Status codes:

| Status | Error | Meaning |
| --- | --- | --- |
| `400` | `InvalidDomain` | `domain` is empty or does not contain a dot after normalization. |
| `400` | `InvalidArchiveDate` | `date` is missing, incorrectly formatted, or not a real calendar date. |
| `404` | `NotFound` | The requested `/api/*` route does not exist. |
| `503` | `WaybackServiceUnavailable` | CDX and fallback availability requests did not return any successful upstream response. |
| `500` | `UnexpectedError` | An unexpected server error occurred. |

## Search Behavior

### Domain candidates

The server normalizes the input domain and searches up to two candidates:

| Input | Candidates |
| --- | --- |
| `apple.com` | `apple.com`, `www.apple.com` |
| `www.apple.com` | `www.apple.com`, `apple.com` |
| `https://Apple.com/store?x=1` | `apple.com`, `www.apple.com` |

Candidates are tried in order. If the first candidate returns at least one usable CDX snapshot, the second candidate is not queried.

### Requested timestamp

The requested date is converted to noon UTC for Wayback queries. For example, `2019-02-21` becomes `20190221120000`.

Using noon instead of midnight gives the ranking step a neutral midpoint for captures on the requested date.

### CDX queries

For each candidate, Truffle sends two CDX requests in parallel:

1. A "before" query ending at the requested timestamp.
2. An "after" query starting at the requested timestamp.

Both requests use:

| Parameter | Value |
| --- | --- |
| `output` | `json` |
| `fl` | `timestamp,original,statuscode,mimetype,digest` |
| `collapse` | `digest` |
| `filter` | `statuscode:200` |
| `limit` | `-10` for before, `10` for after |

The before query also sets `fastLatest=true` and `to=<requested timestamp>`. The after query sets `from=<requested timestamp>`.

CDX rows are converted into snapshot objects with:

| Field | Description |
| --- | --- |
| `candidate` | Domain candidate that produced the row. |
| `digest` | CDX content digest, if present. |
| `mimetype` | CDX MIME type, if present. |
| `original` | Original captured URL from CDX. |
| `replayUrl` | Wayback replay URL using the `if_` replay mode. |
| `statuscode` | CDX status code, usually `200` because of the filter. |
| `timestamp` | Wayback timestamp in `YYYYMMDDhhmmss` format. |

### Ranking

Snapshots are deduplicated by `timestamp` plus `original`, then sorted by:

1. Absolute time distance from the requested date at noon UTC.
2. Candidate order, so the normalized input candidate wins ties over its `www` or non-`www` alternate.
3. Timestamp order.

The top-ranked snapshot is returned as `snapshot`. Up to five remaining ranked snapshots are returned as `alternates`.

### Fallback availability lookup

If CDX produces no usable snapshots, Truffle queries:

```text
https://archive.org/wayback/available?url=<domain>&timestamp=<requested timestamp>
```

When the availability API returns an available `closest` snapshot, that snapshot is normalized into the same response shape as CDX results. Availability fallback snapshots do not include `digest` or `mimetype`.

### Retry and timeout policy

Each upstream JSON request uses:

| Setting | Default |
| --- | --- |
| Attempts | `3` |
| Initial retry delay | `750ms` |
| Backoff | Exponential |
| Timeout per attempt | `45000ms` |

Retries are used for network failures, malformed JSON, timeouts, HTTP `429`, and HTTP `5xx` responses. Non-retryable upstream failures stop retrying for that request.

The before and after CDX requests are allowed to partially fail. If one side fails but the other side succeeds with snapshots, the search still succeeds.

## Client Usage

Frontend code calls the API through `searchWaybackForDate` in `src/lib/wayback.ts`.

```ts
const result = await searchWaybackForDate('apple.com', {
  day: '21',
  month: '02',
  year: '2019',
});

const snapshot = result.snapshot;
```

The client normalizes API responses so `alternates` and `candidates` are always arrays, and `snapshot` is either a snapshot object or `null`.
