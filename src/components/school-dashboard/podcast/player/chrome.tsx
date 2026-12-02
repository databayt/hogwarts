// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { usePathname } from "next/navigation"
import { Loader2, Pause, Play, RotateCcw, RotateCw, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer"
import { Slider } from "@/components/ui/slider"

import { formatClock } from "../format"
import { usePodcastLabels } from "../use-labels"
import { SPEEDS, usePodcastPlayer } from "./provider"

function Cover({ src, className }: { src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className={cn("bg-muted object-cover", className)}
      draggable={false}
    />
  ) : (
    <div className={cn("bg-muted", className)} aria-hidden />
  )
}

function Skip30({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={onClick}
      className="relative size-10 rounded-full"
    >
      <RotateCw className="size-7" strokeWidth={1.75} />
      <span className="absolute text-[9px] leading-none font-bold">30</span>
    </Button>
  )
}

/** The floating glass pill: cover, title, show, play/pause, +30. */
function MiniPlayer() {
  const p = usePodcastPlayer()
  const { labels, dir } = usePodcastLabels()
  const pathname = usePathname()
  const ep = p.episode
  if (!ep) return null
  // The radio's own tab bar sits at the bottom edge; the pill rides above it.
  const inRadio = /\/podcast(\/|$)/.test(pathname ?? "")

  return (
    <div
      dir={dir}
      className={cn(
        "pointer-events-none fixed inset-x-0 z-50 flex justify-center px-3",
        inRadio
          ? "bottom-[calc(5.25rem+env(safe-area-inset-bottom))]"
          : "bottom-[calc(1rem+env(safe-area-inset-bottom))]"
      )}
    >
      <div
        role="group"
        aria-label={labels.player.nowPlaying}
        className="border-border/60 bg-background/70 pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-full border p-1.5 ps-1.5 pe-2 shadow-lg backdrop-blur-xl backdrop-saturate-150"
      >
        <button
          type="button"
          onClick={() => p.setSheetOpen(true)}
          aria-label={labels.player.open}
          className="flex min-w-0 flex-1 items-center gap-3 text-start"
        >
          <Cover src={ep.coverUrl} className="size-11 shrink-0 rounded-lg" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">
              {ep.title}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
              {p.error ? labels.player.loadFailed : ep.showTitle}
            </span>
          </span>
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={p.playing ? labels.player.pause : labels.player.play}
          onClick={p.toggle}
          className="size-10 rounded-full"
        >
          {p.loading && !p.playing ? (
            <Loader2 className="size-5 animate-spin" />
          ) : p.playing ? (
            <Pause className="size-6 fill-current" />
          ) : (
            <Play className="size-6 fill-current" />
          )}
        </Button>
        <Skip30 onClick={() => p.skip(30)} label={labels.player.skip30} />
      </div>
    </div>
  )
}

function FullPlayerBody() {
  const p = usePodcastPlayer()
  const { labels, dir } = usePodcastLabels()
  const ep = p.episode
  if (!ep) return null
  const isVideo = ep.mediaType === "VIDEO"
  const max = Math.max(p.duration, 1)

  return (
    <div
      dir={dir}
      className="mx-auto flex w-full max-w-md flex-col gap-6 px-6 pb-8"
    >
      {isVideo ? (
        <div
          ref={p.setVideoSlot}
          className="bg-muted aspect-video w-full overflow-hidden rounded-2xl"
        />
      ) : (
        <Cover
          src={ep.coverUrl}
          className="mx-auto aspect-square w-full max-w-72 rounded-3xl shadow-xl"
        />
      )}

      <div className="space-y-1 text-center">
        <p className="line-clamp-2 text-lg font-bold">{ep.title}</p>
        <p className="text-muted-foreground text-sm">{ep.showTitle}</p>
      </div>

      <div className="space-y-2">
        <Slider
          dir={dir}
          min={0}
          max={max}
          step={1}
          value={[Math.min(p.currentTime, max)]}
          onValueChange={([v]) => p.seek(v)}
          aria-label={labels.player.scrubber}
        />
        <div
          dir="ltr"
          className="text-muted-foreground flex justify-between text-xs tabular-nums"
        >
          <span>{formatClock(p.currentTime)}</span>
          <span>{formatClock(p.duration)}</span>
        </div>
      </div>

      <div dir="ltr" className="flex items-center justify-center gap-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={labels.player.back15}
          onClick={() => p.skip(-15)}
          className="relative size-12 rounded-full"
        >
          <RotateCcw className="size-8" strokeWidth={1.75} />
          <span className="absolute text-[10px] leading-none font-bold">
            15
          </span>
        </Button>
        <Button
          type="button"
          size="icon"
          aria-label={p.playing ? labels.player.pause : labels.player.play}
          onClick={p.toggle}
          className="size-16 rounded-full"
        >
          {p.loading && !p.playing ? (
            <Loader2 className="size-7 animate-spin" />
          ) : p.playing ? (
            <Pause className="size-8 fill-current" />
          ) : (
            <Play className="size-8 fill-current" />
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={labels.player.forward30}
          onClick={() => p.skip(30)}
          className="relative size-12 rounded-full"
        >
          <RotateCw className="size-8" strokeWidth={1.75} />
          <span className="absolute text-[10px] leading-none font-bold">
            30
          </span>
        </Button>
      </div>

      <div
        role="group"
        aria-label={labels.player.speed}
        className="flex items-center justify-center gap-2"
      >
        {SPEEDS.map((s) => (
          <Button
            key={s}
            type="button"
            size="sm"
            variant={p.rate === s ? "default" : "outline"}
            onClick={() => p.setRate(s)}
            className="rounded-full tabular-nums"
          >
            {s}x
          </Button>
        ))}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={p.close}
        className="text-muted-foreground mx-auto"
      >
        <X className="size-4" />
        {labels.player.close}
      </Button>
    </div>
  )
}

/** Drawer on a phone, Dialog on a desktop; the same body in both. */
function FullPlayer() {
  const p = usePodcastPlayer()
  const { labels } = usePodcastLabels()
  const isMobile = useIsMobile()

  if (isMobile) {
    return (
      <Drawer open={p.sheetOpen} onOpenChange={p.setSheetOpen}>
        <DrawerContent className="z-[60]">
          <DrawerTitle className="sr-only">
            {labels.player.nowPlaying}
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            {p.episode?.title}
          </DrawerDescription>
          <FullPlayerBody />
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open={p.sheetOpen} onOpenChange={p.setSheetOpen}>
      <DialogContent className="z-[60] max-w-md gap-0 p-0 pt-8 sm:max-w-md">
        <DialogTitle className="sr-only">
          {labels.player.nowPlaying}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {p.episode?.title}
        </DialogDescription>
        <FullPlayerBody />
      </DialogContent>
    </Dialog>
  )
}

export default function PlayerChrome() {
  return (
    <>
      <MiniPlayer />
      <FullPlayer />
    </>
  )
}
