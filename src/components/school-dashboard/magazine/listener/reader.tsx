// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel"

import { saveMagazineProgress } from "../actions"
import { fill, formatNumber } from "../format"
import type { IssueDetailDTO } from "../types"
import { useMagazineLabels } from "../use-labels"
import { ZoomPane, type ZoomControl } from "./zoom-pane"

const SAVE_DEBOUNCE_MS = 700

/**
 * The full-screen reader: the shadcn Carousel (Embla) with one zoomable image
 * per page. The start page comes from the URL once; after that the carousel is
 * the source of truth and the URL follows it with `history.replaceState` (a
 * `router.replace` to another `[page]` segment would remount this tree and
 * reload every image).
 */
export function ReaderView({
  issue,
  startIndex,
}: {
  issue: IssueDetailDTO
  startIndex: number
}) {
  const { labels, lang, dir, isRTL } = useMagazineLabels()
  const router = useRouter()
  const total = issue.pages.length
  const issueHref = `/${lang}/magazine/${issue.id}`

  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(startIndex)
  const zoomedRef = useRef(false)
  const zoomControl = useRef<ZoomControl | null>(null)
  const thumbs = useRef<(HTMLButtonElement | null)[]>([])

  const opts = useMemo(
    () => ({
      direction: dir,
      startIndex,
      // Zoomed in, a drag pans the image; it must not turn the page.
      watchDrag: () => !zoomedRef.current,
    }),
    [dir, startIndex]
  )

  const onZoomChange = useCallback((zoomed: boolean) => {
    zoomedRef.current = zoomed
  }, [])

  // Carousel -> state.
  useEffect(() => {
    if (!api) return
    const onSelect = () => {
      // The pane that is leaving is still the published one: put it back to 1x.
      zoomControl.current?.reset()
      setCurrent(api.selectedScrollSnap())
    }
    api.on("select", onSelect)
    return () => {
      api.off("select", onSelect)
    }
  }, [api])

  // State -> URL (no navigation, no remount). The first run is the page the
  // URL already names.
  const urlSynced = useRef(false)
  useEffect(() => {
    if (!urlSynced.current) {
      urlSynced.current = true
      return
    }
    window.history.replaceState(null, "", `${issueHref}/${current + 1}`)
  }, [current, issueHref])

  // Thumbnail strip follows the page.
  useEffect(() => {
    thumbs.current[current]?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    })
  }, [current])

  // Save the page, debounced; flush on leaving.
  const latest = useRef(startIndex)
  const dirty = useRef(true)
  const flush = useCallback(() => {
    if (!dirty.current) return
    dirty.current = false
    void saveMagazineProgress(issue.id, latest.current)
  }, [issue.id])
  useEffect(() => {
    latest.current = current
    dirty.current = true
    const timer = setTimeout(flush, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [current, flush])
  useEffect(() => {
    window.addEventListener("pagehide", flush)
    return () => {
      window.removeEventListener("pagehide", flush)
      flush()
    }
  }, [flush])

  // Keys. The carousel's own handler is replaced below: it ignores direction.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        if (isRTL) api?.scrollNext()
        else api?.scrollPrev()
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        if (isRTL) api?.scrollPrev()
        else api?.scrollNext()
      } else if (e.key === "Escape") {
        router.push(issueHref)
      } else if (e.key === "+" || e.key === "=") {
        zoomControl.current?.zoomBy(1.5)
      } else if (e.key === "-") {
        zoomControl.current?.zoomBy(1 / 1.5)
      } else if (e.key === "0") {
        zoomControl.current?.reset()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [api, isRTL, router, issueHref])

  const page = issue.pages[current]
  const counter = fill(labels.reader.pageOf, {
    n: formatNumber(current + 1, lang),
    total: formatNumber(total, lang),
  })

  const arrow = (side: "prev" | "next") => (
    <button
      type="button"
      aria-label={side === "prev" ? labels.reader.prev : labels.reader.next}
      onClick={() => (side === "prev" ? api?.scrollPrev() : api?.scrollNext())}
      disabled={side === "prev" ? current === 0 : current === total - 1}
      className={cn(
        "absolute top-1/2 z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition-opacity hover:bg-white/25 disabled:opacity-0 md:grid",
        side === "prev" ? "start-3" : "end-3"
      )}
    >
      {side === "prev" ? (
        <ChevronLeft className="size-6 rtl:rotate-180" />
      ) : (
        <ChevronRight className="size-6 rtl:rotate-180" />
      )}
    </button>
  )

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-[60] flex flex-col bg-black text-white"
    >
      <header className="flex items-center gap-3 px-3 py-2">
        <Link
          href={issueHref}
          aria-label={labels.reader.close}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20"
        >
          <X className="size-5" />
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-sm font-semibold tabular-nums" aria-live="polite">
            {counter}
          </p>
          {page?.title || page?.section ? (
            <p className="truncate text-xs text-white/70">
              {[page.section, page.title].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            aria-label={labels.reader.zoomOut}
            onClick={() => zoomControl.current?.zoomBy(1 / 1.5)}
            className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          >
            <Minus className="size-5" />
          </button>
          <button
            type="button"
            aria-label={labels.reader.zoomIn}
            onClick={() => zoomControl.current?.zoomBy(1.5)}
            className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          >
            <Plus className="size-5" />
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <Carousel
          opts={opts}
          setApi={setApi}
          className="h-full [&>div]:h-full"
          // The carousel maps ArrowLeft to "previous" whatever the direction;
          // the window handler above is direction-aware, so mute this one.
          onKeyDownCapture={() => undefined}
        >
          <CarouselContent className="ms-0 h-full">
            {issue.pages.map((p, i) => (
              <CarouselItem key={p.id} className="h-full ps-0">
                {Math.abs(i - current) <= 1 && p.imageUrl ? (
                  <ZoomPane
                    src={p.imageUrl}
                    alt={p.title ?? fill(labels.issue.pageLabel, { n: i + 1 })}
                    active={i === current}
                    onZoomChange={onZoomChange}
                    controlRef={zoomControl}
                  />
                ) : Math.abs(i - current) <= 1 ? (
                  <p className="grid size-full place-items-center text-sm text-white/60">
                    {labels.reader.noImage}
                  </p>
                ) : null}
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
        {arrow("prev")}
        {arrow("next")}
      </div>

      <nav
        aria-label={labels.reader.thumbnails}
        className="flex gap-2 overflow-x-auto px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
      >
        {issue.pages.map((p, i) => (
          <button
            key={p.id}
            type="button"
            ref={(el) => {
              thumbs.current[i] = el
            }}
            aria-label={fill(labels.issue.pageLabel, {
              n: formatNumber(i + 1, lang),
            })}
            aria-current={i === current ? "true" : undefined}
            onClick={() => api?.scrollTo(i)}
            className={cn(
              "h-16 shrink-0 overflow-hidden rounded-lg border-2 bg-white/10 transition-opacity",
              i === current
                ? "border-white"
                : "border-transparent opacity-60 hover:opacity-100"
            )}
            style={{
              aspectRatio: p.width && p.height ? p.width / p.height : 3 / 4,
            }}
          >
            {p.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.imageUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : null}
          </button>
        ))}
      </nav>
    </div>
  )
}
