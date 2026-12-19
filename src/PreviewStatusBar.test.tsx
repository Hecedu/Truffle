import React from 'react';
import { act, render, screen } from '@testing-library/react';
import PreviewStatusBar from './PreviewStatusBar';

const props = {
  domain: 'example.com',
  capturedLabel: 'Jun 20, 2000',
  replayUrl: 'https://web.archive.org/web/2000if_/http://example.com/',
  isLoading: true,
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

test('says what is loading and starts at zero', () => {
  render(<PreviewStatusBar {...props} />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening example.com as captured Jun 20, 2000');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
});

test('omits the date when the capture date is unknown', () => {
  render(<PreviewStatusBar {...props} capturedLabel={null} />);
  expect(screen.getByRole('status')).toHaveTextContent(/^Opening example\.com/);
  expect(screen.getByRole('status')).not.toHaveTextContent(/as captured/);
});

test('advances with time but stays under 100', () => {
  render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(4000); });
  const value = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'));
  expect(value).toBeGreaterThan(40);
  expect(value).toBeLessThanOrEqual(95);
});

test('switches to the slow message with a new-tab link after 8 seconds', () => {
  render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(7800); });
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.getByRole('status')).toHaveTextContent('Still loading');
  const link = screen.getByRole('link', { name: /open in a new tab/i });
  expect(link).toHaveAttribute('href', props.replayUrl);
  expect(link).toHaveAttribute('target', '_blank');
});

test('snaps to 100 on load, then goes away', () => {
  const { rerender } = render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(1000); });
  rerender(<PreviewStatusBar {...props} isLoading={false} />);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('load before first tick still removes the bar', () => {
  const { rerender } = render(<PreviewStatusBar {...props} />);
  rerender(<PreviewStatusBar {...props} isLoading={false} />);
  act(() => { jest.advanceTimersByTime(400); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(jest.getTimerCount()).toBe(0);
});

test('unmount mid-load leaves no timers', () => {
  const { unmount } = render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(1000); });
  unmount();
  expect(jest.getTimerCount()).toBe(0);
});

test('restarts when remounted under a new key', () => {
  const { rerender } = render(<PreviewStatusBar key='a' {...props} />);
  act(() => { jest.advanceTimersByTime(9000); });
  rerender(<PreviewStatusBar key='b' {...props} domain='other.org' />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening other.org');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
});

test('renders nothing when the page is not loading', () => {
  render(<PreviewStatusBar {...props} isLoading={false} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('stops ticking once a hung load has settled at the cap', () => {
  render(<PreviewStatusBar {...props} />);
  act(() => { jest.advanceTimersByTime(31000); });
  expect(jest.getTimerCount()).toBe(0);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '95');
  expect(screen.getByRole('status')).toHaveTextContent('Still loading');
});

test('says the page has loaded before it goes away', () => {
  const { rerender } = render(<PreviewStatusBar {...props} />);
  rerender(<PreviewStatusBar {...props} isLoading={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loaded example.com');
});

test('hands keyboard focus on when the slow link disappears on load', () => {
  const target = React.createRef<HTMLButtonElement>();
  const view = (isLoading: boolean) => (
    <>
      <PreviewStatusBar {...props} isLoading={isLoading} focusAfterLoadRef={target} />
      <button ref={target}>page</button>
    </>
  );
  const { rerender } = render(view(true));
  act(() => { jest.advanceTimersByTime(8200); });
  screen.getByRole('link', { name: /open in a new tab/i }).focus();
  rerender(view(false));
  expect(target.current).toHaveFocus();
});

test('leaves focus alone on load when the link did not have it', () => {
  const target = React.createRef<HTMLButtonElement>();
  const { rerender } = render(<><PreviewStatusBar {...props} focusAfterLoadRef={target} /><button ref={target}>page</button></>);
  act(() => { jest.advanceTimersByTime(8200); });
  rerender(<><PreviewStatusBar {...props} isLoading={false} focusAfterLoadRef={target} /><button ref={target}>page</button></>);
  expect(target.current).not.toHaveFocus();
});

test('speaks of the next page when the site is not known yet', () => {
  const { rerender } = render(<PreviewStatusBar {...props} domain={null} capturedLabel={null} />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening the next page');
  rerender(<PreviewStatusBar {...props} domain={null} capturedLabel={null} isLoading={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('Page loaded');
});
