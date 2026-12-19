import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import * as wayback from './lib/wayback';
import { WaybackSearchResult } from './lib/wayback';

jest.mock('./lib/wayback', () => {
  const actual = jest.requireActual('./lib/wayback');

  return {
    ...actual,
    searchWaybackForDate: jest.fn(actual.searchWaybackForDate),
  };
});

const archiveResult: WaybackSearchResult = {
  alternates: [
    {
      candidate: 'example.com',
      replayUrl: 'https://web.archive.org/web/20000601010101if_/http://example.com/',
      timestamp: '20000601010101',
    },
  ],
  candidates: ['example.com', 'www.example.com'],
  requestedDate: '2000-06-21',
  requestedDateLabel: 'Jun 21, 2000',
  searchedDomain: 'example.com',
  snapshot: {
    candidate: 'www.example.com',
    replayUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
    timestamp: '20000620010101',
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();

  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ([]),
  })) as unknown as typeof fetch;
});

async function renderPreview() {
  const searchWaybackForDate = wayback.searchWaybackForDate as jest.MockedFunction<typeof wayback.searchWaybackForDate>;
  searchWaybackForDate.mockResolvedValueOnce(archiveResult);

  const view = render(<App />);
  fireEvent.change(screen.getByLabelText(/company or domain/i), { target: { value: 'example.com' } });
  fireEvent.click(screen.getByRole('button', { name: /dig!/i }));

  return {
    ...view,
    iframe: await screen.findByTitle(/archived preview of example.com/i),
  };
}

test('renders the search form and date selectors', () => {
  render(<App />);

  expect(screen.getByText(/dig the past of your favorite websites/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/company or domain/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/select month/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/select day/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/select year/i)).toBeInTheDocument();
});

test('renders an iframe preview after a successful archive search', async () => {
  const { container } = await renderPreview();

  expect(screen.getByTitle(/archived preview of example.com/i)).toBeInTheDocument();
  expect(container.querySelector('.truffle-topbar')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /hide preview/i })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /open full page/i })).toHaveAttribute(
    'href',
    'https://web.archive.org/web/20000620010101if_/http://www.example.com/',
  );
  // The note gives the date the snapshot was captured, not the date asked for.
  expect(screen.getByText('Closest archived page found: Jun 20, 2000')).toBeInTheDocument();
});

test('supports immersive preview navigation controls and iframe loading state', async () => {
  const { container, iframe } = await renderPreview();

  expect(screen.getByRole('status')).toHaveTextContent('Opening example.com as captured Jun 20, 2000');
  expect(screen.getByRole('progressbar', { name: /page loading estimate/i })).toBeInTheDocument();

  fireEvent.load(iframe);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /hide top navigation/i }));
  expect(container.querySelector('.truffle-topbar')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /show top navigation/i })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /show top navigation/i }));
  expect(container.querySelector('.truffle-topbar')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /close preview/i }));
  expect(screen.queryByTitle(/archived preview of example.com/i)).not.toBeInTheDocument();
});

test('the era is chosen in the era gallery, not by the date', () => {
  const { container } = render(<App />);
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  const page = () => container.querySelector('.App');

  expect(page()).toHaveAttribute('data-era', 'geocities');

  fireEvent.change(screen.getByLabelText(/select year/i), { target: { value: '2024' } });
  expect(page()).toHaveAttribute('data-era', 'geocities');

  fireEvent.click(screen.getByRole('button', { name: /choose an era/i }));
  const gallery = screen.getByRole('dialog', { name: /the era gallery/i });
  // The era the page is wearing stands in the centre of the carousel.
  expect(screen.getByRole('button', { name: /^homepage era, 1995–2000$/i })).toHaveAttribute('aria-current', 'true');

  // Turning the carousel, by button or by keyboard, changes the page straight away.
  fireEvent.click(screen.getByRole('button', { name: /next era/i }));
  expect(page()).toHaveAttribute('data-era', 'portal');
  expect(localStorage.getItem('truffleEra')).toBe('portal');
  expect(screen.getByRole('link', { name: /read about table-layout portal on wikipedia/i })).toHaveAttribute(
    'href',
    'https://en.wikipedia.org/wiki/Web_portal',
  );
  fireEvent.keyDown(gallery, { key: 'ArrowRight' });
  expect(page()).toHaveAttribute('data-era', 'flash');
  fireEvent.keyDown(gallery, { key: 'ArrowLeft' });
  expect(page()).toHaveAttribute('data-era', 'portal');

  // A year on the timeline jumps straight to its era.
  fireEvent.click(screen.getByRole('button', { name: /go to skeuomorphism/i }));
  expect(page()).toHaveAttribute('data-era', 'skeuo');

  // Enter settles on the piece in the centre and closes the gallery.
  fireEvent.keyDown(gallery, { key: 'Enter' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(page()).toHaveAttribute('data-era', 'skeuo');

  // Clicking a piece off to the side only brings it to the centre.
  fireEvent.click(screen.getByRole('button', { name: /choose an era/i }));
  fireEvent.click(screen.getByRole('button', { name: /^flat design, 2013–2015$/i }));
  expect(page()).toHaveAttribute('data-era', 'flat');
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  // Clicking the piece in the centre chooses it and closes the gallery.
  fireEvent.click(screen.getByRole('button', { name: /^flat design, 2013–2015$/i }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(page()).toHaveAttribute('data-era', 'flat');

  // Dragging across the carousel turns it, and the click that ends the drag chooses nothing.
  fireEvent.click(screen.getByRole('button', { name: /choose an era/i }));
  const flatPiece = screen.getByRole('button', { name: /^flat design, 2013–2015$/i });
  // jsdom has no PointerEvent, so the pointer events are sent as mouse events of the same names.
  const pointer = (type: string, clientX: number) =>
    fireEvent(flatPiece, new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
  pointer('pointerdown', 200);
  pointer('pointermove', 130);
  pointer('pointerup', 130);
  fireEvent.click(flatPiece);
  expect(page()).toHaveAttribute('data-era', 'material');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  pointer('pointerdown', 130);
  pointer('pointermove', 200);
  pointer('pointerup', 200);
  expect(page()).toHaveAttribute('data-era', 'flat');
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

  // Escape closes without changing anything.
  fireEvent.click(screen.getByRole('button', { name: /choose an era/i }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(page()).toHaveAttribute('data-era', 'flat');
});

// The Wayback page sends JSON text. A page that is leaving has no window left to name
// as the sender, so its message arrives with no source.
function sendFromFrame(iframe: HTMLElement, data: { event: string, [key: string]: unknown }, origin = 'https://web.archive.org') {
  fireEvent(window, new MessageEvent('message', {
    data: JSON.stringify(data),
    origin,
    source: data.event === 'pagehide' ? null : (iframe as HTMLIFrameElement).contentWindow,
  }));
}

test('brings the status bar back when a new page starts arriving inside the preview', async () => {
  const { iframe } = await renderPreview();
  fireEvent.load(iframe);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

  sendFromFrame(iframe, { event: 'pagehide', pageUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/' });
  expect(screen.getByRole('status')).toHaveTextContent('Opening the next page');

  sendFromFrame(iframe, { event: 'playbackReady', pageUrl: 'https://web.archive.org/web/20000510193039/http://itools.mac.com/itoolsmainpc.html' });
  expect(screen.getByRole('status')).toHaveTextContent('Opening itools.mac.com as captured May 10, 2000');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

  fireEvent.load(iframe);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
});

test('ignores navigation messages that do not come from the preview frame', async () => {
  const { iframe } = await renderPreview();
  fireEvent.load(iframe);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

  const message = { event: 'playbackReady', pageUrl: 'https://web.archive.org/web/20000510193039/http://itools.mac.com/' };
  sendFromFrame(iframe, message, 'https://evil.example');
  fireEvent(window, new MessageEvent('message', { data: JSON.stringify(message), origin: 'https://web.archive.org', source: window }));
  fireEvent(window, new MessageEvent('message', { data: JSON.stringify(message), origin: 'https://web.archive.org', source: null }));
  sendFromFrame(iframe, { event: 'set height', value: 120 });

  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('keeps the first page\'s bar running, with its searched name, when the page announces itself', async () => {
  const { iframe } = await renderPreview();
  sendFromFrame(iframe, { event: 'playbackReady', pageUrl: 'https://web.archive.org/web/20000620010101if_/http://www.example.com/' });
  expect(screen.getByRole('status')).toHaveTextContent('Opening example.com as captured Jun 20, 2000');
});
