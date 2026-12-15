import React, { useEffect, useId, useRef, useState } from 'react';
import './EraGallery.css';
import { DESIGN_ERAS, EraId, formatEraYears } from './lib/eras';

interface EraGalleryProps {
  selectedId: EraId;
  onSelect: (id: EraId) => void;
  onClose: () => void;
}

const FOCUSABLE = 'a[href], button:not([disabled])';
// Pieces further than this from the centre are out of sight.
const VISIBLE_EITHER_SIDE = 3;
// How far a finger or the mouse has to drag to turn the carousel by one piece.
const DRAG_PER_PIECE = 56;

// The era setting, as a museum carousel: each era of web design is a framed
// piece, and the one in the centre, under the spotlight, is the one the page
// is wearing. Turning the carousel changes the page straight away; Enter or a
// click on the centre piece settles the choice and closes the gallery.
// It is rendered outside .App and has its own stylesheet, so it looks the
// same whichever era is on.
function EraGallery({ selectedId, onSelect, onClose }: EraGalleryProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(0, DESIGN_ERAS.findIndex((era) => era.id === selectedId));
  const selected = DESIGN_ERAS[selectedIndex];

  // Take the keyboard focus while open, and give it back afterwards.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const pageOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = pageOverflow;
      opener?.focus?.();
    };
  }, []);

  const turnTo = (index: number) => {
    const next = Math.min(DESIGN_ERAS.length - 1, Math.max(0, index));
    if (next !== selectedIndex) {
      onSelect(DESIGN_ERAS[next].id);
    }
  };

  // Dragging sideways across the carousel turns it, one piece for every
  // DRAG_PER_PIECE pixels, for as long as the drag goes on.
  const drag = useRef({ active: false, x: 0, turned: false });
  const [isDragging, setIsDragging] = useState(false);
  const onDragStart = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    drag.current = { active: true, x: event.clientX, turned: false };
  };
  const onDragMove = (event: React.PointerEvent) => {
    const state = drag.current;
    if (!state.active) {
      return;
    }
    const moved = event.clientX - state.x;
    if (Math.abs(moved) < DRAG_PER_PIECE) {
      return;
    }
    // Dragging to the left pulls the next piece in from the right.
    turnTo(selectedIndex + (moved < 0 ? 1 : -1));
    state.x = event.clientX;
    state.turned = true;
    setIsDragging(true);
  };
  const onDragEnd = () => {
    drag.current.active = false;
    setIsDragging(false);
  };
  // The click that ends a drag is not a choice.
  const wasDrag = () => {
    const turned = drag.current.turned;
    drag.current.turned = false;
    return turned;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    // Enter settles on the piece in the centre, wherever the focus is. Links keep Enter.
    if (event.key === 'Enter' && !(event.target as HTMLElement).closest('a')) {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      turnTo(
        event.key === 'ArrowLeft' ? selectedIndex - 1
          : event.key === 'ArrowRight' ? selectedIndex + 1
            : event.key === 'Home' ? 0 : DESIGN_ERAS.length - 1,
      );
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) {
      return;
    }
    // Keep Tab inside the gallery.
    const stops = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter((stop) => stop.tabIndex >= 0);
    if (stops.length === 0) {
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className='era-gallery__backdrop'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className='era-gallery'
        role='dialog'
        aria-modal='true'
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className='era-gallery__header'>
          <div>
            <h2 id={titleId} className='era-gallery__title'>The era gallery</h2>
          </div>
          <button type='button' className='era-gallery__close' onClick={onClose}>Close</button>
        </header>

        {/* The backlight takes its colour from the era in the centre. */}
        <div className='era-carousel' data-era={selected.id}>
          <button
            type='button'
            className='era-carousel__turn era-carousel__turn--back'
            aria-label='Previous era'
            disabled={selectedIndex === 0}
            onClick={() => turnTo(selectedIndex - 1)}
          >
            <svg viewBox='0 0 24 24' width='22' height='22' aria-hidden='true' focusable='false'>
              <path d='M15 4 7 12l8 8' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' />
            </svg>
          </button>

          <ol
            className={isDragging ? 'era-carousel__stage era-carousel__stage--dragging' : 'era-carousel__stage'}
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            onPointerLeave={onDragEnd}
          >
            {DESIGN_ERAS.map((era, index) => {
              const offset = index - selectedIndex;
              const isCentre = offset === 0;
              const isInView = Math.abs(offset) <= VISIBLE_EITHER_SIDE;
              return (
                <li
                  key={era.id}
                  className={isCentre ? 'era-piece era-piece--centre' : 'era-piece'}
                  style={{
                    '--offset': offset,
                    '--distance': Math.abs(offset),
                    '--side': Math.sign(offset),
                    visibility: isInView ? 'visible' : 'hidden',
                  } as React.CSSProperties}
                >
                  <button
                    type='button'
                    className='era-piece__frame'
                    aria-label={`${era.name}, ${formatEraYears(era)}`}
                    aria-current={isCentre ? 'true' : undefined}
                    tabIndex={isCentre ? 0 : -1}
                    onClick={() => {
                      // A piece off to the side comes to the centre; the centre
                      // piece is the choice, so clicking it closes the gallery.
                      if (wasDrag()) {
                        return;
                      }
                      if (isCentre) {
                        onClose();
                      } else {
                        turnTo(index);
                      }
                    }}
                  >
                    {/* A miniature of the era's look, drawn in CSS. */}
                    <span className={`era-specimen era-specimen--${era.id}`} aria-hidden='true'>
                      <span className='era-specimen__logo'>Truffle!</span>
                      <span className='era-specimen__row'>
                        <span className='era-specimen__field' />
                        <span className='era-specimen__button'>Dig!</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <button
            type='button'
            className='era-carousel__turn era-carousel__turn--on'
            aria-label='Next era'
            disabled={selectedIndex === DESIGN_ERAS.length - 1}
            onClick={() => turnTo(selectedIndex + 1)}
          >
            <svg viewBox='0 0 24 24' width='22' height='22' aria-hidden='true' focusable='false'>
              <path d='m9 4 8 8-8 8' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' />
            </svg>
          </button>
        </div>

        {/* The wall label for the piece in the centre. Every era's label is laid
            out in the same spot and only the centre one shown, so the card is
            always as tall as the longest label and the gallery never resizes. */}
        <div className='era-label' aria-live='polite'>
          {DESIGN_ERAS.map((era) => {
            const isShown = era.id === selected.id;
            return (
              <div
                key={era.id}
                className='era-label__text'
                aria-hidden={isShown ? undefined : true}
                style={{ visibility: isShown ? 'visible' : 'hidden' }}
              >
                <h3 className='era-label__name'>{era.name}</h3>
                <p className='era-label__years'>{formatEraYears(era)}</p>
                <p className='era-label__summary'>{era.summary}</p>
                {
                  era.wikipedia ?
                    <a
                      className='era-label__link'
                      href={era.wikipedia}
                      target='_blank'
                      rel='noreferrer'
                      aria-label={`Read about ${era.name} on Wikipedia`}
                    >
                      Read about it on Wikipedia
                    </a> : <></>
                }
              </div>
            );
          })}
        </div>

        {/* The same eras as a timeline, for jumping straight to one. */}
        <ol className='era-timeline'>
          {DESIGN_ERAS.map((era, index) => (
            <li key={era.id} className='era-timeline__stop'>
              <button
                type='button'
                className='era-timeline__year'
                aria-label={`Go to ${era.name}`}
                aria-pressed={index === selectedIndex}
                onClick={() => turnTo(index)}
              >
                {era.from}
              </button>
            </li>
          ))}
        </ol>

        <p className='era-gallery__hint'>Turn the carousel by dragging it or with the arrow keys. Press Enter, or click the piece in the centre, to choose it.</p>
      </div>
    </div>
  );
}

export default EraGallery;
