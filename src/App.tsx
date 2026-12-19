import React, { useState, useEffect, useRef } from 'react';
import "bootstrap/dist/css/bootstrap.min.css"
import './App.css';
import DomainSearchInput, { CompanySuggestion } from './DomainSearchInput';
import { setPetStyle } from './petStyle';
import {
  DateParts,
  formatArchiveDateLabel,
  formatSnapshotDateLabel,
  getDaysInMonth,
  InvalidArchiveDateError,
  normalizeDomain,
  searchWaybackForDate,
  WaybackSearchResult,
  WaybackSnapshot,
  WaybackSearchProgress,
  WaybackServiceError,
} from './lib/wayback';
import EraGallery from './EraGallery';
import PreviewStatusBar from './PreviewStatusBar';
import { describeReplayUrl, readReplayMessage, WAYBACK_ORIGIN } from './lib/replayMessages';
import { DEFAULT_ERA_ID, EraId, getEraById, isEraId } from './lib/eras';

// three.js is only fetched when the pig is shown, and only where WebGL exists.
const PigViewer = React.lazy(() => import('./PigViewer'));
const PigSearchViewer = React.lazy(() => import('./PigSearchViewer'));
const TruffleViewer = React.lazy(() => import('./TruffleViewer'));
const canShowPig = typeof window !== 'undefined' && 'WebGLRenderingContext' in window;

const COMPANY_LOOKUP_DELAY_MS = 200;
const ERA_STORAGE_KEY = 'truffleEra';

function readStoredEra(): EraId {
  try {
    const stored = localStorage.getItem(ERA_STORAGE_KEY);
    return isEraId(stored) ? stored : DEFAULT_ERA_ID;
  } catch {
    return DEFAULT_ERA_ID;
  }
}

type FrameVisit = {
  count: number,
  page: { domain: string, capturedLabel: string | null, url: string } | null,
}

const FIRST_VISIT: FrameVisit = { count: 0, page: null }

/** A bar restarted by a message is taken down after this long even if no load is reported. */
const FRAME_VISIT_TIMEOUT_MS = 45000

const SEARCH_PROGRESS_STEPS: { step: WaybackSearchProgress['step'], label: string }[] = [
  {
    step: 'prepare',
    label: 'Preparing request',
  },
  {
    step: 'availability',
    label: 'Checking availability',
  },
  {
    step: 'cdx-before',
    label: 'CDX before',
  },
  {
    step: 'cdx-after',
    label: 'CDX after',
  },
  {
    step: 'complete',
    label: 'Opening archive preview',
  },
]

const FLYING_PIG_ASCII = String.raw`
     .--.  .--.
      \  \/  /       ~ home ~
   ____\____/_
^..^          \9
(oo)__________/
`.slice(1, -1)

const DIGGING_PIG_ASCII = String.raw`
        _____
  ^..^       \9
  (oo)_______/
 .,;'  WW  WW
`.slice(1, -1)

function App() {
  const [isThemeDark, setIsThemeDark] = useState(false)
  const [eraId, setEraId] = useState<EraId>(readStoredEra)
  const [isEraGalleryOpen, setIsEraGalleryOpen] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [error, setError] = useState('')
  const [companyQuery, setCompanyQuery] = useState('')
  const [selectedDomain, setSelectedDomain] = useState('')
  const [suggestions, setSuggestions] = useState<CompanySuggestion[]>([])
  // Company lookups wait for a pause in typing, and only the latest one may answer.
  const lookupTimer = useRef<number>()
  const lookupId = useRef(0)
  const [isLoadingCompanies, setIsLoadingCompanies] = useState(false)
  const [searchResult, setSearchResult] = useState<WaybackSearchResult | null>(null)
  const [activeSnapshot, setActiveSnapshot] = useState<WaybackSnapshot | null>(null)
  const [isTopNavHidden, setIsTopNavHidden] = useState(false)
  const [isIframeLoading, setIsIframeLoadingState] = useState(false)
  // Read by the message listener below, which must know the current value at once.
  const isIframeLoadingRef = useRef(false)
  const setIsIframeLoading = (isLoading: boolean) => {
    isIframeLoadingRef.current = isLoading
    setIsIframeLoadingState(isLoading)
  }
  // Pages opened by following links inside the preview. `count` is how many have
  // started arriving since the searched page (0 = still the searched page); `page`
  // is what the Wayback page has said about the latest one, when it has said anything.
  const [frameVisit, setFrameVisit] = useState<FrameVisit>(FIRST_VISIT)
  const previewFrameRef = useRef<HTMLIFrameElement>(null)
  const appRef = useRef<HTMLDivElement>(null)
  const [searchProgressState, setSearchProgressState] = useState<WaybackSearchProgress>({
    detail: 'Preparing archive search.',
    step: 'prepare',
  })
  const [searchingDomain, setSearchingDomain] = useState('')
  const [dateParts, setDateParts] = useState<DateParts>({ day: '21', month: '06', year: '2000' })

  const months = [
    { value: '01', label: 'Jan' },
    { value: '02', label: 'Feb' },
    { value: '03', label: 'Mar' },
    { value: '04', label: 'Apr' },
    { value: '05', label: 'May' },
    { value: '06', label: 'Jun' },
    { value: '07', label: 'Jul' },
    { value: '08', label: 'Aug' },
    { value: '09', label: 'Sep' },
    { value: '10', label: 'Oct' },
    { value: '11', label: 'Nov' },
    { value: '12', label: 'Dec' },
  ]
  const days = Array.from(
    { length: getDaysInMonth(Number(dateParts.year), Number(dateParts.month)) },
    (_, idx) => String(idx + 1).padStart(2, '0'),
  )
  const minYear = 1990
  const maxYear = new Date().getFullYear()
  const years = Array.from({ length: maxYear - minYear + 1 }, (_, idx) => String(minYear + idx))
  const hasPreview = Boolean(searchResult && activeSnapshot)
  // When the Wayback metadata never answered, the snapshot is only a replay URL
  // aimed at noon on the requested date, so its capture date is not known.
  const isGuessedSnapshot = Boolean(searchResult?.requestedDate)
    && activeSnapshot?.timestamp === `${searchResult?.requestedDate?.replace(/-/g, '')}120000`
  const snapshotDateLabel = activeSnapshot ? formatSnapshotDateLabel(activeSnapshot.timestamp) : null
  const snapshotDateNote = snapshotDateLabel && !isGuessedSnapshot
    ? `Closest archived page found: ${snapshotDateLabel}`
    : `Closest archived page near ${searchResult?.requestedDateLabel || formatArchiveDateLabel(dateParts)}`
  // What the status bar says is opening: the searched site, or a page reached by a link.
  const isFollowedLink = frameVisit.count > 0
  const statusDomain = isFollowedLink
    ? frameVisit.page?.domain ?? null
    : searchResult?.searchedDomain || activeSnapshot?.candidate || null
  const statusCapturedLabel = isFollowedLink || isGuessedSnapshot
    ? frameVisit.page?.capturedLabel ?? null
    : snapshotDateLabel
  // The page dresses itself in the era of web design chosen in the era gallery.
  const era = getEraById(eraId)
  const isStyledEra = era.id !== 'hypertext' && era.id !== 'geocities'
  const logo = era.logo === 'image'
    ? <img
        className='truffle-logo'
        src={isThemeDark ? require('./Assets/truffle_logo_light.png') : require('./Assets/truffle_logo.png')}
        alt='Truffle!'
      />
    : <span className='truffle-wordmark'>Truffle!</span>
  // The 3D pig, its truffle and the loading-screen hunt keep their on-screen size in
  // every era; what changes is how finely, how smoothly and with what shading they
  // are drawn. Each scene is keyed by era so it is rebuilt in the new style.
  // On a dark page a black outline alone would vanish, so it gets a white edge.
  const petLook = `${era.id}-${era.pet.outline && isThemeDark ? 'dark' : 'light'}`
  setPetStyle({
    shading: era.pet.shading,
    antialias: era.pet.antialias,
    outline: era.pet.outline
      ? { width: era.pet.outline, color: '#000', halo: isThemeDark ? { width: 2, color: '#fff' } : undefined }
      : null,
  })
  const petProps = { detail: era.pet.detail, framesPerSecond: era.pet.framesPerSecond }
  // The clip-art pig GIFs and the spinning logo belong to the homepage and portal
  // years. Before animated GIFs the pigs are drawn in text; after those years
  // the GIFs are gone and the logo is the still, modern one.
  const isTextOnlyEra = era.id === 'hypertext'
  const isGifEra = era.id === 'geocities' || era.id === 'portal'
  const flyingPig = isTextOnlyEra
    ? <pre className='truffle-footer__deco truffle-ascii-pig' role='img' aria-label="A pig flying home, drawn in text characters">{FLYING_PIG_ASCII}</pre>
    : isGifEra
      ? <img className='truffle-footer__deco' src={require('./Assets/pigflying.gif')} alt="Pigs flying with the word 'home' attached"/>
      : <></>
  const diggingPig = isTextOnlyEra
    ? <pre className='truffle-loading__image truffle-ascii-pig' role='img' aria-label='Archive search in progress'>{DIGGING_PIG_ASCII}</pre>
    : isGifEra
      ? <img className='truffle-loading__image' src={require('./Assets/pig_eating_md_clr.gif')} alt="Archive search in progress"/>
      : <></>
  const footerBadge = isGifEra
    ? <img className='truffle-footer__badge' src={require('./Assets/bllage.gif')} alt="B Llage logo continuously spinning"/>
    : <img
        className='truffle-footer__badge truffle-footer__badge--still'
        // Served as plain files from public/: the build's SVG loader rejects their embedded metadata.
        // The neo-brutal footer tile stays white in dark mode, so it always takes the light drawing.
        src={`${process.env.PUBLIC_URL}/bllage-2026-${isThemeDark && era.id !== 'neobrutal' ? 'dark' : 'light'}.svg`}
        alt='B-Llage logo'
      />
  const visibleProgressStep = searchProgressState.step === 'availability-hit' || searchProgressState.step === 'best-effort'
    ? 'complete'
    : searchProgressState.step === 'cdx-hit'
      ? 'cdx-after'
      : searchProgressState.step
  const searchStepIndex = Math.max(
    0,
    SEARCH_PROGRESS_STEPS.findIndex((step) => step.step === visibleProgressStep),
  )
  const searchStep = SEARCH_PROGRESS_STEPS[searchStepIndex] || SEARCH_PROGRESS_STEPS[0]
  const searchProgress = Math.round(((searchStepIndex + 1) / SEARCH_PROGRESS_STEPS.length) * 100)

  const clearPreview = () => {
    setSearchResult(null)
    setActiveSnapshot(null)
    setIsTopNavHidden(false)
    setIsIframeLoading(false)
    setFrameVisit(FIRST_VISIT)
  }

  async function getWebsite(event?: React.FormEvent, domainOverride?: string) {
    if (event) event.preventDefault()
    setError('')

    const domainToUse = normalizeDomain(
      domainOverride || selectedDomain || suggestions[0]?.domain || companyQuery,
    )

    if (!domainToUse || !domainToUse.includes('.')) {
      setIsSearching(false)
      setError('Pick a company or enter a full domain to continue.')
      return
    }

    cancelCompanyLookup()
    setSuggestions([])
    setIsSearching(true)
    setSearchProgressState({
      detail: `Preparing ${domainToUse} for ${formatArchiveDateLabel(dateParts)}.`,
      step: 'prepare',
    })
    setSearchingDomain(domainToUse)
    clearPreview()

    try {
      const result = await searchWaybackForDate(domainToUse, dateParts, fetch, setSearchProgressState)

      if (!result.snapshot) {
        setIsSearching(false)
        setError(`No archived homepage was found near ${formatArchiveDateLabel(dateParts)} for ${domainToUse}. Try another date.`)
        return
      }

      setSearchProgressState({
        candidate: result.snapshot.candidate,
        detail: 'Opening archive preview.',
        step: 'complete',
      })
      setSearchResult(result)
      setIsIframeLoading(true)
      setFrameVisit(FIRST_VISIT)
      setActiveSnapshot(result.snapshot)
      setIsTopNavHidden(false)
      setIsSearching(false)
    } catch (lookupError) {
      setIsSearching(false)

      if (lookupError instanceof InvalidArchiveDateError || lookupError instanceof WaybackServiceError) {
        setError(lookupError.message)
        return
      }

      setError('An unexpected error occurred. Please try again.')
    }
  }
  const chooseEra = (id: EraId) => {
    setEraId(id);
    try {
      localStorage.setItem(ERA_STORAGE_KEY, id);
    } catch {
      // The choice still applies for this visit.
    }
  }
  const sunIcon = (
      <svg className='truffle-icon' viewBox='0 0 24 24' width='1em' height='1em' aria-hidden='true' focusable='false'>
        <circle cx='12' cy='12' r='4.6' fill='currentColor' />
        <path d='M12.00 4.40 L12.00 1.40 M17.37 6.63 L19.50 4.50 M19.60 12.00 L22.60 12.00 M17.37 17.37 L19.50 19.50 M12.00 19.60 L12.00 22.60 M6.63 17.37 L4.50 19.50 M4.40 12.00 L1.40 12.00 M6.63 6.63 L4.50 4.50' fill='none' stroke='currentColor' strokeWidth='2.4' strokeLinecap='round' />
      </svg>
  )
  const eraSettingsButton = (className: string) => (
    <button
      type='button'
      className={className}
      onClick={() => setIsEraGalleryOpen(true)}
      aria-label='Choose an era'
      title='Choose an era'
    >
      <svg className='truffle-icon' viewBox='0 0 24 24' width='1em' height='1em' fill='currentColor' fillRule='evenodd' aria-hidden='true' focusable='false'>
        <path d='M10.09 4.03 L10.54 1.10 L13.46 1.10 L13.91 4.03 L16.28 5.01 L18.67 3.26 L20.74 5.33 L18.99 7.72 L19.97 10.09 L22.90 10.54 L22.90 13.46 L19.97 13.91 L18.99 16.28 L20.74 18.67 L18.67 20.74 L16.28 18.99 L13.91 19.97 L13.46 22.90 L10.54 22.90 L10.09 19.97 L7.72 18.99 L5.33 20.74 L3.26 18.67 L5.01 16.28 L4.03 13.91 L1.10 13.46 L1.10 10.54 L4.03 10.09 L5.01 7.72 L3.26 5.33 L5.33 3.26 L7.72 5.01 Z M8.40 12.00 a3.6 3.6 0 1 0 7.20 0 a3.6 3.6 0 1 0 -7.20 0 Z' />
      </svg>
    </button>
  )
  const onDarkThemeButton = () => {
    //save the theme in local storage
    localStorage.setItem('isThemeDark', JSON.stringify(!isThemeDark));
    setIsThemeDark(!isThemeDark);
  }
  const cancelCompanyLookup = () => {
    window.clearTimeout(lookupTimer.current);
    lookupId.current += 1; // any answer still on its way is now out of date
    setIsLoadingCompanies(false);
  }
  const companyChangeHandler = (value: string) => {
    setCompanyQuery(value);
    setSelectedDomain('');
    setError('');
    cancelCompanyLookup();

    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const id = lookupId.current;
    setIsLoadingCompanies(true);
    lookupTimer.current = window.setTimeout(async () => {
      let companies: CompanySuggestion[] = [];
      try {
        const response = await fetch(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(value)}`)

        if (!response.ok) {
          throw new Error(`Autocomplete request failed with status ${response.status}`)
        }

        companies = (await response.json()) || [];
      } catch (_) {
        companies = [];
      }
      if (id === lookupId.current) {
        setSuggestions(companies);
        setIsLoadingCompanies(false);
      }
    }, COMPANY_LOOKUP_DELAY_MS);
  }
  const onSuggestionClick = (domain: string) => {
    setSelectedDomain(normalizeDomain(domain));
    setError('');
    getWebsite(undefined, domain);
  }
  const dateChangeHandler = (key: 'day' | 'month' | 'year') => (e: React.FormEvent<HTMLSelectElement>) => {
    const value = e.currentTarget?.value
    if (!value) return
    setError('')
    setDateParts((prev) => ({ ...prev, [key]: value }));
  }

  useEffect(() => {
    const maxDay = getDaysInMonth(Number(dateParts.year), Number(dateParts.month))

    if (Number(dateParts.day) > maxDay) {
      setDateParts((prev) => ({ ...prev, day: String(maxDay).padStart(2, '0') }))
    }
  }, [dateParts.day, dateParts.month, dateParts.year]);

  useEffect(() => {
    const handleShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsSearching(false);
    };
    window.addEventListener('pageshow', handleShow);
    return () => window.removeEventListener('pageshow', handleShow);
  }, []);

  useEffect(() => {
    const storedTheme = localStorage.getItem('isThemeDark');
    if (storedTheme) {
      setIsThemeDark(JSON.parse(storedTheme));
    } else {
      localStorage.setItem('isThemeDark', JSON.stringify(isThemeDark));
    }
    setIsSearching(false);
  }, [isThemeDark]);


  // Following a link inside the preview loads a new archived page in the same frame.
  // The frame is another site's, so the click itself cannot be seen; but the Wayback
  // page tells its embedder when a new page starts to arrive, and the status bar
  // comes back from then until the frame reports it loaded.
  useEffect(() => {
    if (!hasPreview) return undefined

    const handleMessage = (event: MessageEvent) => {
      const frame = previewFrameRef.current
      if (!frame || event.origin !== WAYBACK_ORIGIN) return

      const message = readReplayMessage(event.data)
      if (!message) return
      // A page that is leaving has no window left to be the source; anything else
      // must come from the preview frame itself.
      const isFromFrame = message.event === 'pagehide'
        ? event.source === null || event.source === frame.contentWindow
        : event.source === frame.contentWindow
      if (!isFromFrame) return

      // A page that is leaving says nothing about the one replacing it.
      const described = message.event === 'pagehide' ? null : describeReplayUrl(message.pageUrl)
      const page = described && message.pageUrl ? { ...described, url: message.pageUrl } : null

      if (!isIframeLoadingRef.current) {
        setIsIframeLoading(true)
        setFrameVisit((visit) => ({ count: visit.count + 1, page }))
      } else if (page) {
        setFrameVisit((visit) => ({ ...visit, page }))
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [hasPreview])

  // The frame's load event normally ends the bar. If it was missed, do not leave a
  // restarted bar up for good.
  useEffect(() => {
    if (!isIframeLoading || frameVisit.count === 0) return undefined

    const timeout = setTimeout(() => setIsIframeLoading(false), FRAME_VISIT_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [isIframeLoading, frameVisit.count])

  // Browsers paint the page's own background where the app does not reach: behind
  // iOS Safari's status bar and toolbar, and when the page is pulled past its ends.
  // Give the document, and the browser's theme colour, the era's page colour.
  useEffect(() => {
    if (!appRef.current) return
    const style = getComputedStyle(appRef.current)
    // A page that is all gradient has no plain colour; its era names one in --browser-bg.
    const isPlain = style.backgroundColor && style.backgroundColor !== 'transparent' && style.backgroundColor !== 'rgba(0, 0, 0, 0)'
    const color = isPlain ? style.backgroundColor : style.getPropertyValue('--browser-bg').trim()
    if (!color) return

    document.documentElement.style.backgroundColor = color
    document.body.style.backgroundColor = color
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [era.id, isThemeDark, hasPreview])

  return (
    <>
    <div
      ref={appRef}
      className={[
        'App',
        `App--era-${era.id}`,
        isStyledEra ? 'App--styled' : 'App--native',
        isThemeDark ? 'App--dark' : 'App--light',
        hasPreview ? 'App--preview' : 'App--landing',
      ].join(' ')}
      data-era={era.id}>
      {
        isSearching ?
          <div className='truffle-loading-screen'>
            <div className='truffle-loading' role='status' aria-live='polite'>
              {
                // The 3D pig hunts for truffles while the search runs; the old GIF
                // stands in while it loads and wherever WebGL is missing.
                canShowPig ?
                  <React.Suspense fallback={diggingPig}>
                    <PigSearchViewer key={petLook} {...petProps} label='Archive search in progress' />
                  </React.Suspense> :
                  diggingPig
              }
              <p className='truffle-loading__eyebrow'>Searching {searchingDomain || 'the archive'}</p>
              <h5 className='truffle-loading__title'>{searchStep.label}</h5>
              <p className='truffle-loading__detail'>{searchProgressState.detail}</p>
              {
                searchProgressState.candidate ?
                  <p className='truffle-loading__meta'>Candidate: {searchProgressState.candidate}</p> : <></>
              }
              <div
                className='truffle-loading__bar'
                aria-label='Search progress'
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={searchProgress}
                role='progressbar'
              >
                <div className='truffle-loading__bar-fill' style={{ width: `${searchProgress}%` }} />
              </div>
              <ol className='truffle-loading__steps'>
                {SEARCH_PROGRESS_STEPS.map((step, index) => (
                  <li
                    key={step.label}
                    className={index <= searchStepIndex ? 'truffle-loading__step truffle-loading__step--active' : 'truffle-loading__step'}
                  >
                    {step.label}
                  </li>
                ))}
              </ol>
            </div>
          </div> :
          hasPreview && searchResult && activeSnapshot ?
            <div className={`truffle-workspace ${isTopNavHidden ? 'truffle-workspace--nav-hidden' : ''}`}>
              {
                !isTopNavHidden ?
                  <header className='truffle-topbar'>
                    <div className='truffle-topbar__row'>
                      <div className='truffle-topbar__brand'>
                        <button
                          type='button'
                          className='truffle-topbar__logo-button'
                          onClick={clearPreview}
                          aria-label='Close preview'
                          title='Close preview'
                        >
                          {logo}
                        </button>
                        <div className='truffle-topbar__brand-copy'>
                          <p className='m-0'><strong>Previewing {searchResult.searchedDomain || selectedDomain || companyQuery}</strong></p>
                          <p className='m-0'><small>{snapshotDateNote}</small></p>
                        </div>
                      </div>

                      <div className='truffle-topbar__actions'>
                        <a
                          className='truffle-btn truffle-btn--small'
                          href={activeSnapshot.replayUrl}
                          target='_blank'
                          rel='noreferrer'
                        >
                          Open Full Page
                        </a>
                        <button
                          type='button'
                          className='truffle-btn truffle-btn--small'
                          onClick={() => setIsTopNavHidden(true)}
                          aria-label='Hide top navigation'
                          title='Hide top navigation'
                        >
                          ↑
                        </button>
                        <button
                          type='button'
                          className='truffle-btn truffle-btn--small'
                          onClick={onDarkThemeButton}
                          aria-label='Switch between light and dark'
                          title='Switch between light and dark'
                        >
                          {sunIcon}
                        </button>
                        {eraSettingsButton('truffle-btn truffle-btn--small')}
                      </div>
                    </div>

                    <div className='truffle-topbar__row truffle-topbar__row--controls'>
                      <form className='truffle-topbar__form' onSubmit={getWebsite}>
                        <DomainSearchInput
                          className='truffle-topbar__input'
                          value={companyQuery}
                          onChange={companyChangeHandler}
                          onPick={onSuggestionClick}
                          suggestions={suggestions}
                          isLoading={isLoadingCompanies}
                        />
                        <button type='submit' className='truffle-btn truffle-btn--primary'>Dig!</button>
                      </form>
                      <div className='truffle-topbar__dates'>
                        <select className='truffle-select' value={dateParts.month} onChange={dateChangeHandler('month')} aria-label='Select month'>
                          {months.map((month) => (
                            <option key={month.value} value={month.value}>{month.label}</option>
                          ))}
                        </select>
                        <select className='truffle-select' value={dateParts.day} onChange={dateChangeHandler('day')} aria-label='Select day'>
                          {days.map((day) => (
                            <option key={day} value={day}>{day}</option>
                          ))}
                        </select>
                        <select className='truffle-select' value={dateParts.year} onChange={dateChangeHandler('year')} aria-label='Select year'>
                          {years.map((year) => (
                            <option key={year} value={year}>{year}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {
                      error ? <p className='truffle-topbar__error'>{error}</p> : <></>
                    }
                  </header> : <></>
              }

              <section className={`truffle-preview truffle-preview--workspace ${isTopNavHidden ? 'truffle-preview--nav-hidden' : ''} text-start`}>
                <div className='truffle-preview__frame-shell'>
                  {
                    isTopNavHidden ?
                      <button
                        type='button'
                        className='truffle-btn truffle-btn--small truffle-preview__show-nav'
                        onClick={() => setIsTopNavHidden(false)}
                        aria-label='Show top navigation'
                        title='Show top navigation'
                      >
                        ↓
                      </button> : <></>
                  }
                  <PreviewStatusBar
                    key={`status ${activeSnapshot.replayUrl} ${frameVisit.count}`}
                    domain={statusDomain}
                    capturedLabel={statusCapturedLabel}
                    replayUrl={isFollowedLink && frameVisit.page ? frameVisit.page.url : activeSnapshot.replayUrl}
                    isLoading={isIframeLoading}
                    focusAfterLoadRef={previewFrameRef}
                  />
                  <iframe
                    ref={previewFrameRef}
                    key={activeSnapshot.replayUrl}
                    className='truffle-preview__frame'
                    src={activeSnapshot.replayUrl}
                    title={`Archived preview of ${searchResult.searchedDomain || activeSnapshot.candidate}`}
                    referrerPolicy='no-referrer'
                    sandbox='allow-same-origin allow-scripts allow-forms allow-popups allow-modals'
                    onLoad={() => setIsIframeLoading(false)}
                  />
                </div>
              </section>
            </div> :
            <main className='truffle-landing'>
              {
                canShowPig ?
                  <React.Suspense fallback={null}>
                    <TruffleViewer key={petLook} {...petProps} />
                  </React.Suspense> : <></>
              }
              <div className='truffle-shell'>
                <div className='truffle-hero'>
                  <div className='truffle-hero__head'>
                    <h1 className='truffle-hero__logo'>
                      {logo}
                      {era.id === 'web2' ? <span className='truffle-badge'>Beta</span> : <></>}
                    </h1>
                    <p className='truffle-tagline'>Dig the past of your favorite websites...</p>
                  </div>
                  <div className='truffle-panel'>
                    <h2 className='truffle-panel__title'>Search the archive</h2>
                    <form className='truffle-search' onSubmit={getWebsite}>
                      <DomainSearchInput
                        className='truffle-suggest--landing'
                        value={companyQuery}
                        onChange={companyChangeHandler}
                        onPick={onSuggestionClick}
                        suggestions={suggestions}
                        isLoading={isLoadingCompanies}
                      />
                      <button type='submit' className='truffle-btn truffle-btn--primary'>Dig!</button>
                    </form>
                    <div className='truffle-dates'>
                      <select className='truffle-select' value={dateParts.month} onChange={dateChangeHandler('month')} aria-label='Select month'>
                        {months.map((month) => (
                          <option key={month.value} value={month.value}>{month.label}</option>
                        ))}
                      </select>
                      <select className='truffle-select' value={dateParts.day} onChange={dateChangeHandler('day')} aria-label='Select day'>
                        {days.map((day) => (
                          <option key={day} value={day}>{day}</option>
                        ))}
                      </select>
                      <select className='truffle-select' value={dateParts.year} onChange={dateChangeHandler('year')} aria-label='Select year'>
                        {years.map((year) => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                    </div>
                    <p className='truffle-note'><small>Note: Pick a company to auto-fill its domain, or type a full domain and we&apos;ll fetch the closest archived homepage near your date.</small></p>
                    {
                      error ? <p className='truffle-error'>{error}</p> : <></>
                    }
                  </div>
                  <div className='truffle-tools'>
                    <button
                      type='button'
                      className='truffle-btn truffle-theme-toggle'
                      onClick={onDarkThemeButton}
                      aria-label='Switch between light and dark'
                      title='Switch between light and dark'
                    >
                      {sunIcon}
                    </button>
                    {eraSettingsButton('truffle-btn truffle-era-settings')}
                  </div>
                </div>
                {
                  canShowPig ?
                    <div className='truffle-pig-perch'>
                      <React.Suspense fallback={null}>
                        <PigViewer key={petLook} {...petProps} />
                      </React.Suspense>
                    </div> : <></>
                }
                <hr className={canShowPig ? 'truffle-rule truffle-pig-ground' : 'truffle-rule'}></hr>
                <footer className='truffle-footer'>
                  {footerBadge}
                  <div className='truffle-footer__copy'>
                    <p className='truffle-footer__line'>©2026 B-Llage Digital Media</p>
                    <p className='truffle-footer__line'><small>This project is possible thanks to the <a href='https://archive.org/web/'>Wayback Machine</a> and the <a href='https://archive.org/'>Internet Archive</a>.</small></p>
                    <p className='truffle-footer__line'><small>See more projects by me: <a href='https://hectormagana.art'>Héctor Magaña</a></small></p>
                  </div>
                  {flyingPig}
                </footer>
              </div>
            </main>
      }
    </div>
    {
      // Outside .App on purpose: the gallery looks the same whichever era is on.
      isEraGalleryOpen ?
        <EraGallery selectedId={era.id} onSelect={chooseEra} onClose={() => setIsEraGalleryOpen(false)} /> : <></>
    }
    </>
  );
}

export default App;
