// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import Link from "next/link"
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Share,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

import { formatDuration, relativeTime, remainingSec } from "../format"
import { usePodcastPlayer } from "../player/provider"
import type { EpisodeDTO, ShowDTO } from "../types"
import { usePodcastLabels } from "../use-labels"

/** A cover, or a tile in the show's accent colour when it has none. */
export function CoverTile({
  src,
  accent,
  className,
}: {
  src: string | null
  accent?: string
  className?: string
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        draggable={false}
        className={cn("bg-muted object-cover", className)}
      />
    )
  }
  return (
    <div
      aria-hidden
      className={cn("grid place-items-center text-white/80", className)}
      style={{ background: accent ?? "var(--muted)" }}
    >
      <Radio className="size-1/3" />
    </div>
  )
}

/** "Title ›" with a grey subtitle: the heading of a shelf. */
export function ShelfHeading({
  title,
  subtitle,
  href,
}: {
  title: string
  subtitle?: string
  href?: string
}) {
  const { isRTL } = usePodcastLabels()
  const Chevron = isRTL ? ChevronLeft : ChevronRight
  const heading = (
    <h2 className="flex items-center gap-1 text-2xl font-bold">
      {title}
      {href ? <Chevron className="text-muted-foreground size-5" /> : null}
    </h2>
  )
  return (
    <div className="space-y-0.5">
      {href ? <Link href={href}>{heading}</Link> : heading}
      {subtitle ? (
        <p className="text-muted-foreground text-sm">{subtitle}</p>
      ) : null}
    </div>
  )
}

/** A square rounded cover with a category line and a cadence line. */
export function ShowCard({ show }: { show: ShowDTO }) {
  const { lang } = usePodcastLabels()
  return (
    <Link
      href={`/${lang}/podcast/${show.id}`}
      className="group block w-[42vw] max-w-52 shrink-0 snap-start space-y-2 sm:w-44"
    >
      <CoverTile
        src={show.coverUrl}
        accent={show.accentColor}
        className="aspect-square w-full rounded-2xl shadow-sm transition-transform group-active:scale-[0.98]"
      />
      <div className="space-y-0.5">
        <p className="line-clamp-1 text-sm font-semibold">{show.title}</p>
        {show.category ? (
          <p className="text-muted-foreground line-clamp-1 text-xs">
            {show.category}
          </p>
        ) : null}
        {show.cadence ? (
          <p className="text-muted-foreground line-clamp-1 text-xs">
            {show.cadence}
          </p>
        ) : null}
      </div>
    </Link>
  )
}

/** A horizontal shelf; the next card peeks (about 2.2 are visible). */
export function Shelf({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      {children}
    </div>
  )
}

/** ▶ 32m — plays the episode; shows time left once it has been started. */
export function PlayPill({
  episode,
  tone = "default",
}: {
  episode: EpisodeDTO
  tone?: "default" | "dark"
}) {
  const { labels, lang } = usePodcastLabels()
  const player = usePodcastPlayer()
  const current = player.episode?.id === episode.id
  const playing = current && player.playing
  const left = remainingSec(episode.durationSec, episode.progress)
  const started = !!episode.progress && !episode.progress.completed
  const text = episode.progress?.completed
    ? labels.episode.played
    : formatDuration(left, lang, labels.time)

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        if (playing) player.pause()
        else player.play(episode)
      }}
      aria-label={
        playing
          ? labels.player.pause
          : started
            ? labels.episode.resume
            : labels.episode.play
      }
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold tabular-nums transition-colors",
        tone === "dark"
          ? "bg-white/15 text-white hover:bg-white/25"
          : "bg-primary/10 text-primary hover:bg-primary/15"
      )}
    >
      {playing ? (
        <Pause className="size-4 fill-current" />
      ) : (
        <Play className="size-4 fill-current" />
      )}
      {text}
    </button>
  )
}

/** The row's ⋯: share the episode, or open its show. */
function EpisodeMenu({ episode }: { episode: EpisodeDTO }) {
  const { labels, lang, isRTL, dir } = usePodcastLabels()
  const share = async () => {
    const url = `${window.location.origin}/${lang}/podcast/episode/${episode.id}`
    try {
      if (navigator.share) {
        await navigator.share({ title: episode.title, url })
        return
      }
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success(labels.show.linkCopied)
    } catch {
      toast.error(labels.manage.errors.UNKNOWN)
    }
  }
  return (
    <DropdownMenu dir={dir}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={labels.show.more}
          className="text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-full"
        >
          <MoreHorizontal className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isRTL ? "start" : "end"}
        className="min-w-48 rounded-2xl"
      >
        <DropdownMenuItem onSelect={() => void share()} className="gap-3">
          <Share className="size-4" />
          {labels.show.share}
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="gap-3">
          <Link href={`/${lang}/podcast/${episode.showId}`}>
            <Radio className="size-4" />
            <span className="truncate">{episode.showTitle}</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** One line of an "Episodes" list: relative date, bold title, thumbnail, pill. */
export function EpisodeRow({
  episode,
  showCover,
  href,
}: {
  episode: EpisodeDTO
  showCover?: boolean
  href?: string
}) {
  const { labels, lang, timeZone } = usePodcastLabels()
  const link = href ?? `/${lang}/podcast/episode/${episode.id}`
  return (
    <article className="space-y-3 border-b py-5 last:border-b-0">
      <div className="flex gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-muted-foreground text-xs font-medium">
            {relativeTime(episode.publishedAt, lang, labels.time, timeZone)}
            {showCover ? ` · ${episode.showTitle}` : ""}
          </p>
          <Link href={link} className="block">
            <h3 className="line-clamp-4 text-base leading-snug font-bold">
              {episode.title}
            </h3>
          </Link>
        </div>
        <Link href={link} className="shrink-0" tabIndex={-1} aria-hidden>
          <CoverTile
            src={episode.coverUrl}
            accent={episode.showAccentColor}
            className="size-24 rounded-xl shadow-sm sm:size-28"
          />
        </Link>
      </div>
      {/* The pill row spans the row, so ⋯ sits under the thumbnail. */}
      <div className="flex items-center justify-between">
        <PlayPill episode={episode} />
        <EpisodeMenu episode={episode} />
      </div>
    </article>
  )
}
