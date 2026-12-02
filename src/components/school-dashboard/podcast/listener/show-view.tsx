// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import Link from "next/link"
import { ArrowLeft, ArrowRight, Play } from "lucide-react"

import { episodeCountLabel } from "../format"
import { usePodcastPlayer } from "../player/provider"
import type { ShowPageDTO } from "../types"
import { usePodcastLabels } from "../use-labels"
import { CoverTile, EpisodeRow } from "./cards"
import { FollowCapsule, NotifySheet, useShowFollow } from "./follow"

/**
 * One show: the whole header is tinted with the show's accent colour (data,
 * so an inline style: the one place a colour does not come from a token),
 * then an "Episodes" list on the page background.
 */
export function ShowView({ data }: { data: ShowPageDTO }) {
  const { labels, lang, isRTL } = usePodcastLabels()
  const player = usePodcastPlayer()
  const { show, episodes } = data
  const follow = useShowFollow(show.id, data.isFollowing)
  const Back = isRTL ? ArrowRight : ArrowLeft
  const latest = episodes[0]
  const meta = [
    show.category,
    show.cadence,
    episodeCountLabel(show.episodeCount, lang, labels.show.episodeCount),
  ].filter(Boolean)
  // The floating controls and the pill are cream glass mixed from the accent,
  // as on the reference: never plain white on a coloured header.
  const glass = `color-mix(in oklab, white 72%, ${show.accentColor})`
  const cream = `color-mix(in oklab, white 90%, ${show.accentColor})`

  return (
    <div className="space-y-6">
      <header
        className="relative -mx-2 overflow-hidden px-6 pt-20 pb-7 text-white sm:mx-0 sm:rounded-3xl"
        style={{ background: show.accentColor }}
      >
        <div className="absolute inset-x-4 top-4 flex items-center justify-between">
          <Link
            href={`/${lang}/podcast`}
            aria-label={labels.show.back}
            className="grid size-11 place-items-center rounded-full text-neutral-900 shadow-sm"
            style={{ background: glass }}
          >
            <Back className="size-5" />
          </Link>
          <FollowCapsule show={show} follow={follow} tint={glass} />
        </div>

        <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
          <CoverTile
            src={show.coverUrl}
            accent={show.accentColor}
            className="aspect-square w-1/2 max-w-56 rounded-xl shadow-xl"
          />
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">{show.title}</h1>
            <p
              className="text-base"
              style={{
                color: `color-mix(in oklab, white 65%, ${show.accentColor})`,
              }}
            >
              {show.author}
            </p>
          </div>
          {latest ? (
            <button
              type="button"
              onClick={() => player.play(latest)}
              className="inline-flex h-12 w-full max-w-60 items-center justify-center gap-2 rounded-full text-base font-semibold text-neutral-900 shadow-sm transition-opacity hover:opacity-90"
              style={{ background: cream }}
            >
              <Play className="size-5 fill-current" />
              {labels.show.latestEpisode}
            </button>
          ) : null}
          {show.description ? (
            <p className="w-full text-start text-sm leading-relaxed text-white/90">
              {show.description}
            </p>
          ) : null}
          <p className="w-full text-start text-sm text-white/70">
            {meta.join(" · ")}
          </p>
        </div>
      </header>

      <section>
        <h2 className="pb-1 text-2xl font-bold">{labels.show.episodes}</h2>
        {episodes.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center">
            {labels.show.noEpisodes}
          </p>
        ) : (
          episodes.map((e) => <EpisodeRow key={e.id} episode={e} />)
        )}
      </section>

      <NotifySheet show={show} follow={follow} />
    </div>
  )
}
