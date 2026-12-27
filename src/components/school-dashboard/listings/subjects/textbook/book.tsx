"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import {
  Children,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react"
import Link from "next/link"
import { Check, RotateCcw, X } from "lucide-react"
import { flushSync } from "react-dom"

import { CoverScreen } from "./cover"
import { BookEngine, type Anchor } from "./engine"
import { fill, formatNumber } from "./format"
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  FONTS,
  GUIDE_DIMS,
  LEADINGS,
  MODES,
  oneOf,
  PREF,
  readStorage,
  SCALES,
  THEMES,
  usePreference,
  writeStorage,
  type GuideDim,
} from "./prefs"
import {
  buildIndex,
  clearMarks,
  highlight,
  runSearch,
  type SearchEntry,
  type SearchResult,
} from "./search"
import {
  BookmarkIcon,
  BookmarksSheet,
  ContentsSheet,
  CustomizeSheet,
  LineGuideIcon,
  MenuIcon,
  ReadingMenu,
  SearchSheet,
  SettingsSheet,
} from "./sheets"
import type { TocChapter } from "./spine"
import { TocPage } from "./toc"
import type { BookMeta, CoverInfo, ReaderLabels, SectionMeta } from "./types"

/**
 * The book, one screen per page. Screen one is the cover, screen two the
 * contents, then the text flows the server rendered (`children`, one per
 * chapter). The engine lays every flow out in viewport-sized columns and
 * slides them; this shell owns the chrome the reference reader shows — a
 * running head, a round close button, the page counter and the round menu
 * button — plus the sheets behind the menu. Tap the middle of a page to hide
 * or show the chrome, tap or swipe the edges to turn.
 */
const GAP = 64
type SheetName =
  | null
  | "contents"
  | "bookmarks"
  | "search"
  | "settings"
  | "customize"

/** View Transitions are still ahead of the DOM lib types on some setups. */
type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => {
    finished: Promise<void>
    ready: Promise<void>
  }
}

const posKey = (slug: string) => `hogwarts:textbook:${slug}:pos`
const bookmarksKey = (slug: string) => `hogwarts:textbook:${slug}:bookmarks`

const bookmarkDatesKey = (slug: string) => `${bookmarksKey(slug)}:dates`

function readBookmarkDates(slug: string): Record<string, string> {
  try {
    const v = JSON.parse(readStorage(bookmarkDatesKey(slug)) ?? "{}")
    return v && typeof v === "object" && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function readAnchor(slug: string): Anchor | null {
  try {
    const raw = readStorage(posKey(slug))
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Anchor>
    if (typeof v.sec !== "number") return null
    return {
      sec: v.sec,
      page: typeof v.page === "number" ? v.page : null,
      block: typeof v.block === "number" ? v.block : 0,
    }
  } catch {
    return null
  }
}

function readBookmarks(slug: string): number[] {
  try {
    const v = JSON.parse(readStorage(bookmarksKey(slug)) ?? "[]")
    return Array.isArray(v)
      ? v.filter((n): n is number => Number.isInteger(n))
      : []
  } catch {
    return []
  }
}

export interface BookReaderProps {
  slug: string
  meta: BookMeta
  toc: TocChapter[]
  sections: SectionMeta[]
  cover: CoverInfo
  pdfUrl: string | null
  pagesBaseUrl: string
  subjectHref: string
  labels: ReaderLabels
  uiLang: string
  uiDir: "rtl" | "ltr"
  children: ReactNode
}

export function BookReader({
  slug,
  meta,
  toc,
  sections,
  cover,
  pdfUrl,
  pagesBaseUrl,
  subjectHref,
  labels,
  uiLang,
  uiDir,
  children,
}: BookReaderProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guideRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const turnIdRef = useRef(0)
  const [engine] = useState(() => new BookEngine())
  const snap = useSyncExternalStore(
    engine.subscribe,
    engine.getSnapshot,
    engine.getServerSnapshot
  )

  const [themePref, setThemePref] = usePreference(PREF.theme, "original")
  const [fontPref, setFontPref] = usePreference(PREF.font, "serif")
  const [scalePref, setScalePref] = usePreference(PREF.scale, "1")
  const [leadingPref, setLeadingPref] = usePreference(PREF.leading, "normal")
  const [facsimilePref, setFacsimilePref] = usePreference(PREF.facsimile, "off")
  const [modePref, setModePref] = usePreference(PREF.mode, "light")
  const [brightnessPref, setBrightnessPref] = usePreference(
    PREF.brightness,
    String(BRIGHTNESS_MAX)
  )
  const [rotationPref, setRotationPref] = usePreference(PREF.rotation, "off")
  const [guidePref, setGuidePref] = usePreference(PREF.guide, "off")
  const [guideDimPref, setGuideDimPref] = usePreference(PREF.guideDim, "high")
  const rotationLocked = rotationPref === "on"
  const theme = oneOf(themePref, THEMES, "original")
  const mode = oneOf(modePref, MODES, "light")
  const parsedBrightness = Number(brightnessPref)
  // The slider dims the page; it never turns it off, so the floor holds.
  const brightness = Number.isFinite(parsedBrightness)
    ? Math.min(BRIGHTNESS_MAX, Math.max(BRIGHTNESS_MIN, parsedBrightness))
    : BRIGHTNESS_MAX
  const font = oneOf(fontPref, FONTS, "serif")
  const leading = oneOf(leadingPref, LEADINGS, "normal")
  const parsedScale = Number(scalePref)
  const scaleIdx =
    Number.isInteger(parsedScale) &&
    parsedScale >= 0 &&
    parsedScale < SCALES.length
      ? parsedScale
      : 1
  const scale = SCALES[scaleIdx]
  const facsimile = facsimilePref === "on" && meta.hasPageImages
  // A band over a page image says nothing, so the guide stands down there.
  const guide = guidePref === "on" && !facsimile
  const guideDim = oneOf(guideDimPref, GUIDE_DIMS, "high")

  const [size, setSize] = useState({ W: 360, H: 640, measured: false })
  const [chrome, setChrome] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [guideMenu, setGuideMenu] = useState(false)
  // The page turn rides the View Transition API where the browser has it; off
  // the server and where it is missing, the track's own transform transition
  // is the fallback. Flipped on after mount so hydration matches the server.
  const [pageVT, setPageVT] = useState(false)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [bookmarks, setBookmarks] = useState<number[]>(() =>
    readBookmarks(slug)
  )
  const [bookmarkDates, setBookmarkDates] = useState<Record<string, string>>(
    () => readBookmarkDates(slug)
  )
  // Where the reader stood before a jump: the way back, until a page is turned.
  const [returnTo, setReturnTo] = useState<{
    screen: number
    folio: number
  } | null>(null)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<SearchResult[]>([])
  const indexRef = useRef<SearchEntry[] | null>(null)
  const initializedRef = useRef(false)
  const touchRef = useRef<{ x: number; y: number } | null>(null)

  const rtl = meta.dir === "rtl"
  const lang = uiLang
  // DOM sections: cover, contents, then one per flow.
  const sectionPages = useMemo<(number[] | null)[]>(
    () => [null, null, ...sections.map((s) => s.pages)],
    [sections]
  )

  // ── Page turn ─────────────────────────────────────────────────────────
  useEffect(() => {
    const doc = document as ViewTransitionDocument
    if (typeof doc.startViewTransition === "function") setPageVT(true)
  }, [])

  // Drive a next/prev through a View Transition so the current page slides
  // off over the next one. The engine mutation must be flushed synchronously
  // inside the transition callback so the API captures the after-state; a
  // reduced-motion or unsupported browser just runs the mutation. The
  // view-transition-name is set just for the turn (not permanently) so it
  // never leaves a stacking context that would re-order the chrome — the
  // counter sits over the menu scrim by z-index and must keep doing so. The
  // direction and RTL sign live on <html> because the pseudo-elements read
  // their variables from the view-transition tree, a child of :root.
  const turn = useCallback(
    (run: () => void, dir: "next" | "prev") => {
      const doc = document as ViewTransitionDocument
      const start = doc.startViewTransition?.bind(doc)
      const page = pageRef.current
      const reduce = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)"
      ).matches
      if (!start || reduce || !page) {
        run()
        return
      }
      const id = ++turnIdRef.current
      const html = document.documentElement
      html.dataset.bookTurn = dir
      html.style.setProperty("--book-turn-sign", rtl ? "-1" : "1")
      // Two names, one element: what is captured as "old" belongs to the
      // book-leaf-out group and what is captured as "new" to book-leaf-in, so
      // the two pages land in separate groups whose z-index actually orders
      // them. One shared name puts the outgoing page under the incoming one,
      // which no z-index can undo.
      page.style.viewTransitionName = "book-leaf-out"
      const transition = start(() => {
        flushSync(run)
        page.style.viewTransitionName = "book-leaf-in"
      })
      // A newer turn supersedes this one; only the latest cleans up, so it
      // never strips the direction out from under the turn now running.
      const cleanup = () => {
        if (turnIdRef.current !== id) return
        delete html.dataset.bookTurn
        html.style.removeProperty("--book-turn-sign")
        if (page) page.style.viewTransitionName = ""
      }
      transition.finished.then(cleanup, cleanup)
      // An abort by a newer turn rejects `ready`; that is expected, not an error.
      transition.ready.catch(() => {})
    },
    [rtl]
  )
  // Advancing always slides the current page off over the next; RTL only
  // reverses the side it leaves by, which --book-turn-sign carries.
  const turnNext = useCallback(() => {
    setReturnTo(null)
    turn(() => engine.next(), "next")
  }, [turn, engine])
  const turnPrev = useCallback(() => {
    setReturnTo(null)
    turn(() => engine.prev(), "prev")
  }, [turn, engine])

  // ── Geometry ──────────────────────────────────────────────────────────
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (!r || r.width < 1 || r.height < 1) return
      setSize({
        W: Math.floor(r.width),
        H: Math.floor(r.height),
        measured: true,
      })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Lay out on every geometry or typography change; the CSS variables the
  // flows read are set in this same commit, so measuring here sees them.
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || !size.measured) return
    engine.attach(root)
    engine.layout({
      W: size.W,
      H: size.H,
      G: GAP,
      rtl,
      facsimile,
      sectionPages,
    })
    if (!initializedRef.current) {
      initializedRef.current = true
      const hash = window.location.hash.match(/^#p-(\d+)$/)
      if (hash) engine.goToPage(Number(hash[1]))
      else {
        const saved = readAnchor(slug)
        if (saved) engine.restore(saved)
      }
    }
    // scale/font/leading change the layout through CSS variables.
  }, [engine, size, rtl, facsimile, sectionPages, scale, font, leading, slug])

  // ── Position memory, body lock, keys, toast ───────────────────────────
  useEffect(() => {
    if (!snap.ready) return
    const t = setTimeout(() => {
      const a = engine.currentAnchor
      if (a) writeStorage(posKey(slug), JSON.stringify(a))
    }, 300)
    return () => clearTimeout(t)
  }, [engine, slug, snap.ready, snap.sec, snap.col])

  // A handle for browser tests and debugging, development only.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return
    ;(window as Window & { __book?: BookEngine }).__book = engine
  }, [engine])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheet || menuOpen) {
        if (e.key === "Escape") {
          setSheet(null)
          setMenuOpen(false)
        }
        return
      }
      // Typing, and Space/Enter on a focused control, belong to that control.
      const t = e.target as HTMLElement | null
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable ||
          t.closest("button, a, [role='menuitem']"))
      )
        return
      switch (e.key) {
        case "ArrowLeft":
          if (rtl) turnNext()
          else turnPrev()
          break
        case "ArrowRight":
          if (rtl) turnPrev()
          else turnNext()
          break
        case "ArrowDown":
        case "PageDown":
        case " ":
          e.preventDefault()
          turnNext()
          break
        case "ArrowUp":
        case "PageUp":
          e.preventDefault()
          turnPrev()
          break
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [rtl, sheet, menuOpen, turnNext, turnPrev])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 1800)
    return () => clearTimeout(t)
  }, [toast])

  // A jump remembers the page it left. The first of several wins, so a scrub
  // through the whole book still leads back to where it began.
  const markReturn = () => {
    const now = engine.getSnapshot()
    if (now.sec === 0) return
    const screen = engine.offsetOf(now.sec) + now.col + 1
    const folio = screen
    setReturnTo((was) => was ?? { screen, folio })
  }

  // ── Search ────────────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => {
      if (query.trim().length < 2) {
        setResults([])
        return
      }
      if (!indexRef.current) {
        const els = engine.sectionElements
        indexRef.current = buildIndex(
          els,
          els.map((_, i) => engine.kindOf(i))
        )
      }
      setResults(runSearch(indexRef.current, query))
    }, 200)
    return () => clearTimeout(t)
  }, [query, engine])

  const openResult = (r: SearchResult) => {
    setSheet(null)
    markReturn()
    const root = rootRef.current
    if (root) clearMarks(root)
    if (facsimile) {
      if (r.page != null) engine.goToPage(r.page)
      return
    }
    const hits = highlight(r.el, query)
    if (hits[0]) {
      hits[0].setAttribute("data-active", "")
      engine.goToElement(r.sec, hits[0])
    } else engine.goToElement(r.sec, r.el)
  }

  const changeQuery = (q: string) => {
    const root = rootRef.current
    if (root) clearMarks(root)
    setQuery(q)
  }

  // ── Navigation ────────────────────────────────────────────────────────
  const onStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    const go = target.closest<HTMLElement>("[data-go]")
    if (go) {
      e.preventDefault()
      const p = Number(go.dataset.go)
      if (Number.isFinite(p)) {
        markReturn()
        engine.goToPage(p)
      }
      return
    }
    if (target.closest("a, button, input, [data-chrome]")) return
    if (menuOpen) {
      setMenuOpen(false)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    if (x < 0.22) {
      if (rtl) turnNext()
      else turnPrev()
      return
    }
    if (x > 0.78) {
      if (rtl) turnPrev()
      else turnNext()
      return
    }
    setChrome((c) => !c)
  }

  const onTouchStart = (e: ReactTouchEvent) => {
    const t = e.touches[0]
    touchRef.current = t ? { x: t.clientX, y: t.clientY } : null
  }
  const onTouchEnd = (e: ReactTouchEvent) => {
    const s = touchRef.current
    touchRef.current = null
    const t = e.changedTouches[0]
    if (!s || !t) return
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) < 48 || Math.abs(dy) > 80) return
    // Dragging the page towards the book's start reveals the next page.
    if (dx < 0) {
      if (rtl) turnPrev()
      else turnNext()
    } else if (rtl) turnNext()
    else turnPrev()
  }

  // The capsule holds ONE line, the way the reference does. The line is asked
  // of the browser, not worked out from the leading: paragraphs, headings and
  // openers each sit off any even grid, and a capsule on the grid cut two
  // lines in half.
  const holdLine = useCallback((x: number, y: number): boolean => {
    const node = guideRef.current
    const flow = rootRef.current?.querySelector<HTMLElement>(
      ".book-section[data-current] .book-flow"
    )
    if (!node || !flow) return false
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null
      caretPositionFromPoint?: (
        x: number,
        y: number
      ) => { offsetNode: Node; offset: number } | null
    }
    let at: Node | null = null
    let offset = 0
    if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(x, y)
      at = p?.offsetNode ?? null
      offset = p?.offset ?? 0
    } else {
      const r = doc.caretRangeFromPoint?.(x, y)
      at = r?.startContainer ?? null
      offset = r?.startOffset ?? 0
    }
    if (!at || at.nodeType !== Node.TEXT_NODE || !flow.contains(at))
      return false
    const length = at.textContent?.length ?? 0
    if (length === 0) return false
    const range = document.createRange()
    const start = Math.min(offset, length - 1)
    range.setStart(at, start)
    range.setEnd(at, start + 1)
    const rect = range.getClientRects()[0]
    const parent = at.parentElement
    if (!rect || !rect.height || !parent) return false
    const cs = getComputedStyle(parent)
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.9
    node.style.setProperty("--book-guide-y", `${rect.top + rect.height / 2}px`)
    node.style.setProperty("--book-guide-line", `${line + 2}px`)
    return true
  }, [])
  const trackGuide = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-chrome], .book-guide-menu"))
      return
    holdLine(e.clientX, e.clientY)
  }
  // Turned on, or on a new page, it takes the nearest line to the middle.
  useEffect(() => {
    if (!guide || !snap.ready) return
    const id = requestAnimationFrame(() => {
      const r = viewportRef.current?.getBoundingClientRect()
      if (!r) return
      const x = r.left + r.width / 2
      const mid = r.top + r.height / 2
      for (const step of [0, 14, -14, 28, -28, 56, -56, 112, -112])
        if (holdLine(x, mid + step)) return
    })
    return () => cancelAnimationFrame(id)
  }, [guide, holdLine, snap.ready, snap.sec, snap.col, scale, font, leading])

  const share = async () => {
    setMenuOpen(false)
    const url = window.location.href.replace(/#.*$/, "")
    const shareUrl = snap.page != null ? `${url}#p-${snap.page}` : url
    try {
      if (navigator.share)
        await navigator.share({ title: meta.title, url: shareUrl })
      else {
        await navigator.clipboard.writeText(shareUrl)
        setToast(labels.linkCopied)
      }
    } catch {
      /* dismissed */
    }
  }

  /**
   * Rotation lock. The web can only ask, and only from a browser that both
   * implements the Screen Orientation API and is willing outside fullscreen
   * — so the pref flips either way and a refusal is reported, not swallowed
   * into a dead-looking button.
   */
  const toggleRotation = async () => {
    setMenuOpen(false)
    const next = !rotationLocked
    setRotationPref(next ? "on" : "off")
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (t: string) => Promise<void> })
      | undefined
    try {
      if (!orientation?.lock) throw new Error("unsupported")
      if (next) await orientation.lock(orientation.type)
      else orientation.unlock()
    } catch {
      if (next) setToast(labels.rotationUnsupported)
    }
  }

  const toggleGuide = () => {
    setMenuOpen(false)
    // The reference reads by the guide with the rest of the chrome put away.
    if (!guide) setChrome(false)
    setGuidePref(guide ? "off" : "on")
  }

  const saveBookmarks = (next: number[], added: number | null) => {
    const dates = Object.fromEntries(
      Object.entries(bookmarkDates).filter(([p]) => next.includes(Number(p)))
    )
    if (added != null) dates[added] = new Date().toISOString()
    setBookmarks(next)
    setBookmarkDates(dates)
    writeStorage(bookmarksKey(slug), JSON.stringify(next))
    writeStorage(bookmarkDatesKey(slug), JSON.stringify(dates))
  }
  const toggleBookmark = () => {
    const page = snap.page
    if (page == null) return
    const has = bookmarks.includes(page)
    const next = has
      ? bookmarks.filter((p) => p !== page)
      : [...bookmarks, page].sort((a, b) => a - b)
    saveBookmarks(next, has ? null : page)
    setMenuOpen(false)
    setChrome(true)
    setToast(has ? labels.bookmarkRemoved : labels.bookmarkAdded)
  }
  const removeBookmarks = (gone: number[]) => {
    const next = bookmarks.filter((p) => !gone.includes(p))
    saveBookmarks(next, null)
    if (next.length === 0) setSheet(null)
  }

  // ── Derived chrome ────────────────────────────────────────────────────
  const total = snap.counts.reduce((a, b) => a + b, 0)
  const globalPage = snap.ready
    ? engine.offsetOf(snap.sec) + snap.col + 1
    : null
  const percent =
    total > 1 && globalPage != null
      ? Math.round(((globalPage - 1) / (total - 1)) * 100)
      : 0
  const kind = snap.sec === 0 ? "cover" : snap.sec === 1 ? "toc" : "flow"
  const current = kind === "flow" ? sections[snap.sec - 2] : undefined
  const runningHead =
    kind === "cover"
      ? ""
      : kind === "toc"
        ? labels.contents
        : (current?.title ?? meta.title)
  const marked = snap.page != null && bookmarks.includes(snap.page)
  // The head line says a bookmark was set, in place of a chip over the page.
  const bookmarkNews =
    toast === labels.bookmarkAdded
      ? labels.added
      : toast === labels.bookmarkRemoved
        ? labels.removed
        : null
  const translate = (col: number) =>
    `translateX(${(rtl ? 1 : -1) * col * (size.W + GAP)}px)`
  const dimLabels: Record<GuideDim, string> = {
    high: labels.dimHigh,
    medium: labels.dimMedium,
    low: labels.dimLow,
    none: labels.dimNone,
  }

  return (
    <div
      ref={rootRef}
      className="book"
      dir={uiDir}
      data-theme={theme}
      data-mode={mode}
      data-font={font}
      data-leading={leading}
      data-facsimile={facsimile ? "on" : undefined}
      data-chrome-visible={chrome ? "on" : "off"}
      data-guide={guide ? "on" : undefined}
      data-guide-dim={guide ? guideDim : undefined}
      data-vt={pageVT ? "on" : undefined}
      onPointerMove={guide ? trackGuide : undefined}
      onPointerDown={guide ? trackGuide : undefined}
      style={
        {
          "--book-scale": scale,
          "--book-w": `${size.W}px`,
          "--book-h": `${size.H}px`,
          "--book-gap": `${GAP}px`,
          "--book-dim": (BRIGHTNESS_MAX - brightness) / 100,
        } as CSSProperties
      }
    >
      {/* The page — text, running head and folio — is one snapshot unit so a
          turn slides it whole. The chrome (close, menu, guide) lives outside
          it and cross-fades over itself, invisibly. */}
      <div ref={pageRef} className="book-turn-page">
        <div
          className="book-stage"
          onClick={onStageClick}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div ref={viewportRef} className="book-viewport" dir={meta.dir}>
            <div
              data-section
              data-kind="cover"
              className="book-section"
              data-current={snap.sec === 0 || undefined}
            >
              <CoverScreen
                cover={cover}
                title={meta.title}
                edition={meta.edition}
                labels={labels}
              />
            </div>
            <div
              data-section
              data-kind="toc"
              className="book-section"
              data-current={snap.sec === 1 || undefined}
            >
              <div
                className="book-track"
                data-instant={snap.instant || undefined}
                style={
                  snap.sec === 1
                    ? { transform: translate(snap.col) }
                    : undefined
                }
              >
                <div className="book-flow" dir={meta.dir} lang={meta.lang}>
                  <TocPage
                    toc={toc}
                    labels={labels}
                    lang={lang}
                    offset={meta.offset}
                  />
                </div>
              </div>
            </div>
            {Children.map(children, (child, i) => (
              <div
                data-section
                data-kind="flow"
                className="book-section"
                data-current={snap.sec === i + 2 || undefined}
              >
                <div
                  className="book-track"
                  data-instant={snap.instant || undefined}
                  style={
                    snap.sec === i + 2
                      ? { transform: translate(snap.col) }
                      : undefined
                  }
                >
                  {child}
                </div>
              </div>
            ))}
            {facsimile && kind === "flow" && snap.page != null && (
              <div className="book-facsimile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${pagesBaseUrl}/${snap.page}.webp`}
                  alt={fill(labels.pageImageAlt, {
                    page: formatNumber(snap.page, lang),
                  })}
                  decoding="async"
                />
              </div>
            )}
          </div>
        </div>

        {(bookmarkNews || runningHead) && (
          <div
            className="book-running-head"
            role={bookmarkNews ? "status" : undefined}
          >
            {bookmarkNews ? (
              <>
                <strong>{labels.bookmark}:</strong>
                {bookmarkNews}
              </>
            ) : (
              runningHead
            )}
          </div>
        )}
        {kind !== "cover" && globalPage != null && (
          <div className="book-counter" aria-live="polite">
            {chrome
              ? fill(labels.pageOfTotal, {
                  page: formatNumber(globalPage, lang),
                  total: formatNumber(total, lang),
                })
              : formatNumber(globalPage, lang)}
          </div>
        )}
      </div>
      {chrome && !menuOpen && (
        <Link
          href={subjectHref}
          className="book-round book-close"
          aria-label={labels.close}
          data-chrome
        >
          <X />
        </Link>
      )}
      {chrome && !menuOpen && !guideMenu && (
        <button
          type="button"
          className="book-round book-menu-button"
          aria-label={labels.readingMenu}
          aria-haspopup="menu"
          data-chrome
          onClick={() => setMenuOpen(true)}
        >
          <MenuIcon />
          {marked && (
            <span className="book-badge">
              <BookmarkIcon filled />
            </span>
          )}
        </button>
      )}
      {!chrome && !menuOpen && !guide && marked && (
        <button
          type="button"
          className="book-round book-menu-button book-marked-disc"
          aria-label={labels.readingMenu}
          aria-haspopup="menu"
          data-chrome
          onClick={() => {
            setChrome(true)
            setMenuOpen(true)
          }}
        >
          <BookmarkIcon filled />
        </button>
      )}
      {chrome && !menuOpen && returnTo && (
        <button
          type="button"
          className="book-return"
          aria-label={fill(labels.backToPage, {
            page: formatNumber(returnTo.folio, lang),
          })}
          data-chrome
          onClick={() => {
            engine.goToGlobal(returnTo.screen)
            setReturnTo(null)
          }}
        >
          <span className="book-return-mark">
            <RotateCcw aria-hidden="true" />
          </span>
          {formatNumber(returnTo.folio, lang)}
        </button>
      )}
      {menuOpen && (
        <ReadingMenu
          labels={labels}
          lang={lang}
          rtl={rtl}
          percent={percent}
          rotationLocked={rotationLocked}
          guide={guide}
          bookmarked={marked}
          bookmarkCount={bookmarks.length}
          canBookmark={snap.page != null}
          onClose={() => setMenuOpen(false)}
          onContents={() => {
            setMenuOpen(false)
            setSheet("contents")
          }}
          onScrub={(ratio) => {
            if (total <= 0) return
            markReturn()
            engine.goToGlobal(Math.round(ratio * (total - 1)) + 1)
          }}
          onBookmarks={() => {
            setMenuOpen(false)
            setSheet("bookmarks")
          }}
          onSearch={() => {
            setMenuOpen(false)
            setSheet("search")
          }}
          onSettings={() => {
            setMenuOpen(false)
            setSheet("settings")
          }}
          onShare={share}
          onToggleRotation={toggleRotation}
          onToggleGuide={toggleGuide}
          onBookmark={toggleBookmark}
        />
      )}
      {toast && !bookmarkNews && <div className="book-toast">{toast}</div>}
      {/* The line guide: the reader's line held clear while the rest of the
          page is dimmed back. The lens tracks the pointer straight on the
          node — routing every move through state would repaginate the book on
          a mouse twitch. */}
      {guide && (
        <div ref={guideRef} className="book-guide" aria-hidden="true">
          <div className="book-guide-lens" />
        </div>
      )}
      {/* The guide disc opens the Background Dimming menu, as the reference
          does — how deep to hold the page back, or turn the guide off. */}
      {guide && (
        <button
          type="button"
          className="book-round book-guide-disc"
          aria-label={labels.lineGuideOptions}
          aria-haspopup="menu"
          aria-expanded={guideMenu}
          data-chrome
          onClick={() => setGuideMenu((v) => !v)}
        >
          <LineGuideIcon />
        </button>
      )}
      {guideMenu && (
        <div
          className="book-guide-menu-backdrop"
          role="presentation"
          onClick={() => setGuideMenu(false)}
        >
          <div
            className="book-guide-menu"
            role="menu"
            aria-label={labels.backgroundDimming}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="book-guide-menu-title">
              {labels.backgroundDimming}
            </div>
            {GUIDE_DIMS.map((level) => (
              <button
                key={level}
                type="button"
                role="menuitemradio"
                aria-checked={guideDim === level}
                className="book-guide-menu-item"
                onClick={() => {
                  setGuideDimPref(level)
                  setGuideMenu(false)
                }}
              >
                <span className="book-guide-check">
                  {guideDim === level && <Check aria-hidden="true" />}
                </span>
                <span>{dimLabels[level]}</span>
              </button>
            ))}
            <div className="book-guide-menu-divider" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="book-guide-menu-item"
              onClick={() => {
                setGuidePref("off")
                setGuideMenu(false)
              }}
            >
              <span className="book-guide-check" />
              <span>{labels.lineGuideTurnOff}</span>
            </button>
          </div>
        </div>
      )}
      {/* The brightness veil: it dims the reading screen the way the phone's
          own slider does, and never intercepts a tap. */}
      <div className="book-dim" aria-hidden="true" />

      <ContentsSheet
        open={sheet === "contents"}
        onClose={() => setSheet(null)}
        labels={labels}
        lang={lang}
        toc={toc}
        offset={meta.offset}
        currentPage={snap.page}
        cover={cover}
        bookTitle={meta.title}
        globalPage={globalPage}
        totalPages={total}
        onNavigate={(page) => {
          setSheet(null)
          markReturn()
          engine.goToPage(page)
        }}
      />
      <BookmarksSheet
        open={sheet === "bookmarks"}
        onClose={() => setSheet(null)}
        labels={labels}
        lang={lang}
        title={meta.title}
        bookmarks={bookmarks}
        dates={bookmarkDates}
        currentPage={snap.page}
        nameOf={(page) =>
          toc.filter((ch) => ch.page != null && ch.page <= page).pop()?.name ??
          labels.frontMatter
        }
        printed={(page) =>
          formatNumber(
            meta.offset != null && page - meta.offset > 0
              ? page - meta.offset
              : page,
            lang
          )
        }
        onNavigate={(page) => {
          setSheet(null)
          markReturn()
          engine.goToPage(page)
        }}
        onRemove={removeBookmarks}
      />
      <SearchSheet
        open={sheet === "search"}
        onClose={() => setSheet(null)}
        labels={labels}
        lang={lang}
        offset={meta.offset}
        query={query}
        onQuery={changeQuery}
        results={results}
        onPick={openResult}
      />
      <SettingsSheet
        open={sheet === "settings"}
        onClose={() => setSheet(null)}
        labels={labels}
        lang={lang}
        theme={theme}
        onTheme={setThemePref}
        mode={mode}
        onMode={setModePref}
        scaleIdx={scaleIdx}
        onScaleIdx={(i) =>
          setScalePref(String(Math.min(SCALES.length - 1, Math.max(0, i))))
        }
        brightness={brightness}
        onBrightness={(value) => setBrightnessPref(String(value))}
        onCustomize={() => setSheet("customize")}
      />
      <CustomizeSheet
        open={sheet === "customize"}
        onClose={() => setSheet(null)}
        labels={labels}
        font={font}
        onFont={setFontPref}
        leading={leading}
        onLeading={setLeadingPref}
        pdfUrl={pdfUrl}
        canFacsimile={meta.hasPageImages}
        facsimile={facsimile}
        onFacsimile={(on) => setFacsimilePref(on ? "on" : "off")}
      />
    </div>
  )
}
