import { formatSnapshotDateLabel } from './wayback';

// The Wayback Machine's replay pages post messages to whatever page embeds them.
// This is not a documented interface: it was observed in December 2026 and may change,
// so everything here treats a message it does not recognise as no message at all.
//
//   pagehide       the page in the frame is being replaced (pageUrl is the page leaving;
//                  its window is already gone, so the message arrives with no source)
//   navigate       a script in the page is sending it elsewhere (pageUrl is the destination)
//   playbackReady  a new page has started to arrive (pageUrl is the new page)
//
// An ordinary link click sends nothing until the next page starts to arrive.

export const WAYBACK_ORIGIN = 'https://web.archive.org';

export type ReplayMessage = {
  event: 'pagehide' | 'navigate' | 'playbackReady';
  pageUrl: string | null;
};

const NAVIGATION_EVENTS = ['pagehide', 'navigate', 'playbackReady'];

/** The navigation message in a postMessage payload, or null if it is anything else. */
export function readReplayMessage(data: unknown): ReplayMessage | null {
  let payload = data;

  // The Wayback page sends JSON text rather than an object.
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return null;
    }
  }

  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const { event, pageUrl } = payload as { event?: unknown, pageUrl?: unknown };

  if (typeof event !== 'string' || !NAVIGATION_EVENTS.includes(event)) {
    return null;
  }

  return {
    event: event as ReplayMessage['event'],
    pageUrl: typeof pageUrl === 'string' ? pageUrl : null,
  };
}

/** The site and capture date in a replay address such as .../web/20000510193039/http://a.com/. */
export function describeReplayUrl(replayUrl: string | null): { domain: string, capturedLabel: string | null } | null {
  if (!replayUrl || !replayUrl.startsWith(`${WAYBACK_ORIGIN}/web/`)) {
    return null;
  }

  const match = replayUrl.slice(`${WAYBACK_ORIGIN}/web/`.length).match(/^(\d{4,14})[a-z_]*\/(.+)$/);

  if (!match) {
    return null;
  }

  const [, timestamp, original] = match;

  try {
    const { hostname } = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(original) ? original : `http://${original}`);

    return {
      domain: hostname.replace(/^www\./, ''),
      capturedLabel: timestamp.length >= 8 ? formatSnapshotDateLabel(timestamp) : null,
    };
  } catch {
    return null;
  }
}
