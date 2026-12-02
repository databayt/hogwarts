// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useMemo } from "react"
import Link from "next/link"
import { MoreHorizontal } from "lucide-react"

import type { EpisodeDTO, HomeDTO, ShowDTO } from "../types"
import { usePodcastLabels } from "../use-labels"
import {
  CoverTile,
  EpisodeRow,
  PlayPill,
  Shelf,
  ShelfHeading,
  ShowCard,
} from "./cards"
import { usePodcastSearch } from "./shell"

const norm = (s: string) => s.toLocaleLowerCase().trim()

export function matchesShow(show: ShowDTO, q: string) {
  const n = norm(q)
  return [show.title, show.author, show.category, show.description].some((v) =>
    v ? norm(v).includes(n) : false
  )
}
export function matchesEpisode(ep: EpisodeDTO, q: string) {
  const n = norm(q)
  return [ep.title, ep.showTitle, ep.description].some((v) =>
    v ? norm(v).includes(n) : false
  )
}

/** The dark "Up Next" hero: cover on top, show, title, two lines, ▶ pill. */
function UpNextCard({ episode }: { episode: EpisodeDTO }) {
  const { lang, labels } = usePodcastLabels()
  return (
    <article className="w-full max-w-xs overflow-hidden rounded-3xl bg-neutral-900 text-white shadow-md sm:max-w-sm">
      <Link
        href={`/${lang}/podcast/episode/${episode.id}`}
        className="relative block"
      >
        <CoverTile
          src={episode.coverUrl}
          accent={episode.showAccentColor}
          className="aspect-[4/3] w-full"
        />
        {/* The art melts into the card, as on the reference. */}
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-neutral-900 to-transparent"
        />
      </Link>
      <div className="relative -mt-6 space-y-3 px-5 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-white/60">
            {episode.showTitle}
          </p>
          <Link href={`/${lang}/podcast/episode/${episode.id}`}>
            <h3 className="line-clamp-2 text-xl leading-snug font-bold">
              {episode.title}
            </h3>
          </Link>
          {episode.description ? (
            <p className="line-clamp-2 text-sm text-white/70">
              {episode.description}
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-between pt-1">
          <PlayPill episode={episode} tone="dark" />
          <Link
            href={`/${lang}/podcast/${episode.showId}`}
            aria-label={labels.show.more}
            className="grid size-9 place-items-center rounded-full text-white/70 hover:text-white"
          >
            <MoreHorizontal className="size-5" />
          </Link>
        </div>
      </div>
    </article>
  )
}

export function HomeView({ data }: { data: HomeDTO }) {
  const { labels, lang } = usePodcastLabels()
  const { query } = usePodcastSearch()
  const searching = query.trim().length > 0

  const found = useMemo(
    () => ({
      shows: searching ? data.shows.filter((s) => matchesShow(s, query)) : [],
      episodes: searching
        ? data.latest.filter((e) => matchesEpisode(e, query))
        : [],
    }),
    [data, query, searching]
  )

  if (searching) {
    return (
      <div className="space-y-8">
        <h1 className="text-4xl font-extrabold tracking-tight">
          {labels.tabs.search}
        </h1>
        {found.shows.length === 0 && found.episodes.length === 0 ? (
          <p className="text-muted-foreground py-12 text-center">
            {labels.noResults}
          </p>
        ) : null}
        {found.shows.length > 0 ? (
          <section className="space-y-3">
            <ShelfHeading title={labels.home.shows} />
            <Shelf>
              {found.shows.map((s) => (
                <ShowCard key={s.id} show={s} />
              ))}
            </Shelf>
          </section>
        ) : null}
        {found.episodes.length > 0 ? (
          <section>
            <ShelfHeading title={labels.show.episodes} />
            {found.episodes.map((e) => (
              <EpisodeRow key={e.id} episode={e} showCover />
            ))}
          </section>
        ) : null}
      </div>
    )
  }

  if (!data.upNext && data.shows.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-4xl font-extrabold tracking-tight">
          {labels.home.title}
        </h1>
        <p className="text-muted-foreground py-12 text-center">
          {labels.home.empty}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-10">
      <h1 className="text-4xl font-extrabold tracking-tight">
        {labels.home.title}
      </h1>

      {data.upNext ? (
        <section className="space-y-3">
          <ShelfHeading title={labels.home.upNext} />
          <UpNextCard episode={data.upNext} />
        </section>
      ) : null}

      {data.shows.length > 0 ? (
        <section className="space-y-3">
          <ShelfHeading
            title={labels.home.shows}
            subtitle={labels.home.showsSubtitle}
          />
          <Shelf>
            {data.shows.map((s) => (
              <ShowCard key={s.id} show={s} />
            ))}
          </Shelf>
        </section>
      ) : null}

      {data.latest.length > 0 ? (
        <section className="space-y-1">
          <ShelfHeading
            title={labels.home.latest}
            subtitle={labels.home.latestSubtitle}
          />
          <div>
            {data.latest.map((e) => (
              <EpisodeRow
                key={e.id}
                episode={e}
                showCover
                href={`/${lang}/podcast/episode/${e.id}`}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
