// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import Link from "next/link"
import { Pause, Play } from "lucide-react"

import { Button } from "@/components/ui/button"

import { formatDuration, relativeTime } from "../format"
import { usePodcastPlayer } from "../player/provider"
import type { EpisodePageDTO } from "../types"
import { usePodcastLabels } from "../use-labels"
import { CoverTile } from "./cards"

/** The deep link a notification opens: the episode, played on tap. */
export function EpisodeView({ data }: { data: EpisodePageDTO }) {
  const { labels, lang, timeZone } = usePodcastLabels()
  const player = usePodcastPlayer()
  const { episode, show } = data
  const current = player.episode?.id === episode.id
  const playing = current && player.playing

  return (
    <div className="mx-auto max-w-md space-y-6 text-center">
      <CoverTile
        src={episode.coverUrl}
        accent={show.accentColor}
        className="mx-auto aspect-square w-3/4 max-w-72 rounded-3xl shadow-xl"
      />
      <div className="space-y-2">
        <Link
          href={`/${lang}/podcast/${show.id}`}
          className="text-muted-foreground text-sm font-medium"
        >
          {show.title}
        </Link>
        <h1 className="text-2xl leading-snug font-bold">{episode.title}</h1>
        <p className="text-muted-foreground text-xs">
          {relativeTime(episode.publishedAt, lang, labels.time, timeZone)} ·{" "}
          {formatDuration(episode.durationSec, lang, labels.time)}
        </p>
      </div>
      <Button
        type="button"
        size="lg"
        className="w-full max-w-xs rounded-full"
        onClick={() => (playing ? player.pause() : player.play(episode))}
      >
        {playing ? (
          <Pause className="size-5 fill-current" />
        ) : (
          <Play className="size-5 fill-current" />
        )}
        {playing
          ? labels.player.pause
          : episode.progress && !episode.progress.completed
            ? labels.episode.resume
            : labels.episode.play}
      </Button>
      {episode.description ? (
        <p className="text-start text-sm leading-relaxed whitespace-pre-line">
          {episode.description}
        </p>
      ) : null}
    </div>
  )
}
