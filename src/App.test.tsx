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
});

test('supports immersive preview navigation controls and iframe loading state', async () => {
  const { container, iframe } = await renderPreview();

  expect(screen.getByRole('status')).toHaveTextContent(/loading archived page/i);

  fireEvent.load(iframe);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /hide top navigation/i }));
  expect(container.querySelector('.truffle-topbar')).not.toBeInTheDocument();
  expect(container.querySelector('.truffle-preview__captures')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /show top navigation/i })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /show top navigation/i }));
  expect(container.querySelector('.truffle-topbar')).toBeInTheDocument();
  expect(container.querySelector('.truffle-preview__captures')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /close preview/i }));
  expect(screen.queryByTitle(/archived preview of example.com/i)).not.toBeInTheDocument();
});
