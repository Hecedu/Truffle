import { describeReplayUrl, readReplayMessage, WAYBACK_ORIGIN } from './replayMessages';

test('reads the messages the Wayback page sends about its own navigation', () => {
  expect(readReplayMessage({ event: 'playbackReady', pageUrl: 'https://web.archive.org/web/20000510193039/http://itools.mac.com/itoolsmainpc.html', pageTitle: '' }))
    .toEqual({ event: 'playbackReady', pageUrl: 'https://web.archive.org/web/20000510193039/http://itools.mac.com/itoolsmainpc.html' });
  expect(readReplayMessage({ event: 'pagehide', pageUrl: 'https://web.archive.org/web/2000/http://a.com/' })?.event).toBe('pagehide');
  expect(readReplayMessage({ event: 'navigate', pageUrl: 'https://web.archive.org/web/2000/http://a.com/' })?.event).toBe('navigate');
});

test('ignores messages that are not about navigation, or not shaped as expected', () => {
  expect(readReplayMessage({ event: 'set height', value: 120 })).toBeNull();
  expect(readReplayMessage({ event: 'domContentLoaded', pageUrl: 'https://web.archive.org/web/2000/http://a.com/' })).toBeNull();
  expect(readReplayMessage('playbackReady')).toBeNull();
  expect(readReplayMessage(null)).toBeNull();
  expect(readReplayMessage({ event: 42 })).toBeNull();
  expect(readReplayMessage({ event: 'playbackReady', pageUrl: 7 })).toEqual({ event: 'playbackReady', pageUrl: null });
});

test('describes a replay address as a site and a capture date', () => {
  expect(describeReplayUrl('https://web.archive.org/web/20000510193039/http://itools.mac.com/itoolsmainpc.html'))
    .toEqual({ domain: 'itools.mac.com', capturedLabel: 'May 10, 2000' });
  expect(describeReplayUrl('https://web.archive.org/web/20000621154945if_/http://www.apple.com/'))
    .toEqual({ domain: 'apple.com', capturedLabel: 'Jun 21, 2000' });
  expect(describeReplayUrl('https://web.archive.org/web/20000510185314/store.apple.com/1-800-MY-APPLE/WebObjects/AppleStore'))
    .toEqual({ domain: 'store.apple.com', capturedLabel: 'May 10, 2000' });
});

test('gives up on addresses that are not Wayback replays', () => {
  expect(describeReplayUrl('https://example.com/web/20000510193039/http://a.com/')).toBeNull();
  expect(describeReplayUrl('https://web.archive.org/about')).toBeNull();
  expect(describeReplayUrl('not a url')).toBeNull();
  expect(describeReplayUrl(null)).toBeNull();
});

test('knows where replay messages come from', () => {
  expect(WAYBACK_ORIGIN).toBe('https://web.archive.org');
});

test('reads messages sent as JSON text, which is how the Wayback page sends them', () => {
  expect(readReplayMessage('{"event":"playbackReady","pageUrl":"https://web.archive.org/web/2000/http://a.com/","pageTitle":""}'))
    .toEqual({ event: 'playbackReady', pageUrl: 'https://web.archive.org/web/2000/http://a.com/' });
  expect(readReplayMessage('{"event":"set height","value":120}')).toBeNull();
  expect(readReplayMessage('{not json')).toBeNull();
  expect(readReplayMessage('"playbackReady"')).toBeNull();
});
