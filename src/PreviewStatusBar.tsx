import React, { useEffect, useRef, useState } from 'react';
import { estimateLoadProgress, SLOW_LOAD_MS } from './lib/loadProgress';

const TICK_MS = 200;
/** How long the finished bar stays up, full, before it is removed. Matches the CSS fade. */
const FADE_MS = 400;
const ASCII_CELLS = 10;
/** A load this old has long sat at the cap; nothing more will change until it finishes. */
const STOP_TICKING_MS = 30000;

type PreviewStatusBarProps = {
  /** The site being opened, or null when a page is on its way but not yet known. */
  domain: string | null;
  /** The date the snapshot was captured, or null when it is not known. */
  capturedLabel: string | null;
  replayUrl: string;
  /** True until the preview iframe reports that it has loaded. */
  isLoading: boolean;
  /**
   * Where keyboard focus goes if it is on the slow-load link when the page finishes
   * loading, since the link is about to be removed. Usually the preview iframe.
   */
  focusAfterLoadRef?: React.RefObject<HTMLElement>;
};

/**
 * The strip along the bottom of the archive preview while the archived page loads.
 * Each design era draws it differently in App.css; the throbber, text-character bar
 * and percentage are always rendered and shown only by the eras that use them.
 * Give it a key that changes with the snapshot so it starts again from zero.
 */
function PreviewStatusBar({ domain, capturedLabel, replayUrl, isLoading, focusAfterLoadRef }: PreviewStatusBarProps) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isGone, setIsGone] = useState(!isLoading);

  useEffect(() => {
    if (isLoading) {
      const startedAt = Date.now();
      setIsGone(false);
      setElapsedMs(0);
      const interval = setInterval(() => {
        const elapsed = Date.now() - startedAt;
        setElapsedMs(elapsed);

        if (elapsed >= STOP_TICKING_MS) {
          clearInterval(interval);
        }
      }, TICK_MS);

      return () => clearInterval(interval);
    }

    if (isGone) {
      return undefined;
    }

    // The link stays up while the strip fades, so focus can be moved off it first.
    if (linkRef.current && document.activeElement === linkRef.current) {
      focusAfterLoadRef?.current?.focus();
    }

    const timeout = setTimeout(() => setIsGone(true), FADE_MS);

    return () => clearTimeout(timeout);
  }, [isLoading, isGone, focusAfterLoadRef]);

  if (isGone) {
    return null;
  }

  // Elapsed time stops with the load, so a slow load still counts as slow while fading.
  const isSlow = elapsedMs >= SLOW_LOAD_MS;
  const percent = isLoading ? estimateLoadProgress(elapsedMs) : 100;
  const filledCells = Math.round((percent / 100) * ASCII_CELLS);
  const site = domain || 'the next page';
  const opening = capturedLabel
    ? `Opening ${site} as captured ${capturedLabel}`
    : `Opening ${site}`;
  // Saying so in the live region is how a screen reader learns the wait is over.
  const text = !isLoading
    ? (domain ? `Loaded ${domain}` : 'Page loaded')
    : isSlow ? 'Still loading' : opening;
  const className = [
    'truffle-preview__loader',
    'truffle-status',
    isSlow ? 'truffle-status--slow' : '',
    isLoading ? '' : 'truffle-status--done',
  ].filter(Boolean).join(' ');

  return (
    <div className={className} role='status' aria-live='polite'>
      <span className='truffle-status__throbber' aria-hidden='true' />
      <span className='truffle-status__text'>
        {text}
      </span>
      {
        isSlow ?
          <a ref={linkRef} className='truffle-status__link' href={replayUrl} target='_blank' rel='noreferrer'>
            Open in a new tab
          </a> : <></>
      }
      <span className='truffle-status__ascii' aria-hidden='true'>
        [{'#'.repeat(filledCells)}{'.'.repeat(ASCII_CELLS - filledCells)}]
      </span>
      <div
        className='truffle-status__bar'
        role='progressbar'
        aria-label='Page loading estimate'
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className='truffle-status__bar-fill' style={{ width: `${percent}%` }} />
      </div>
      <span className='truffle-status__percent' aria-hidden='true'>LOADING {percent}%</span>
    </div>
  );
}

export default PreviewStatusBar;
