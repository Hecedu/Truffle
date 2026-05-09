# Truffle

Truffle is a React client for exploring archived websites through the Internet Archive Wayback Machine. It lets a user search by company/domain and date, then opens the closest archived homepage in an embedded preview.

Hosted at https://truffle.hectormagana.art

## Development

Install dependencies:

```sh
npm install
```

Start the local React app and API server:

```sh
npm start
```

Useful scripts:

| Command | Purpose |
| --- | --- |
| `npm start` | Starts the React dev server and local API server. |
| `npm run start:web` | Starts only the React dev server. |
| `npm run start:api` | Starts only the local Node API server on `127.0.0.1:3001`. |
| `npm run build` | Builds the production React app into `build/`. |
| `npm run test:server` | Runs server-side Wayback/CDX tests. |
| `CI=true npm test -- --watchAll=false` | Runs React and frontend helper tests once. |

## Deployment

The project is configured for Netlify.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `build` |
| Functions directory | `netlify/functions` |

`netlify.toml` rewrites `/api/*` routes to Netlify Functions and falls back to `index.html` for client-side routing.

## Wayback Search

The production search flow is split into small API steps so individual Netlify Function calls stay short:

1. The client calls `/api/wayback/availability`.
2. If availability has no snapshot, the client calls `/api/wayback/cdx-direction` for each candidate/direction.
3. The client ranks returned captures.
4. If Wayback metadata is unavailable, the client builds a direct best-effort replay URL.

See [Wayback API](docs/cdx-api.md) for endpoint details and fallback behavior.
