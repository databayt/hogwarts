// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useMemo } from "react"

import type { LibraryDTO } from "../types"
import { usePodcastLabels } from "../use-labels"
import { EpisodeRow, Shelf, ShelfHeading, ShowCard } from "./cards"
import { matchesEpisode, matchesShow } from "./home-view"
import { usePodcastSearch } from "./shell"

export function LibraryView({ data }: { data: LibraryDTO }) {
  const { labels } = usePodcastLabels()
  const { query } = usePodcastSearch()
  const q = query.trim()

  const shows = useMemo(
    () => (q ? data.shows.filter((s) => matchesShow(s, q)) : data.shows),
    [data.shows, q]
  )
  const inProgress = useMemo(
    () =>
      q ? data.inProgress.filter((e) => matchesEpisode(e, q)) : data.inProgress,
    [data.inProgress, q]
  )

  return (
    <div className="space-y-10">
      <h1 className="text-4xl font-extrabold tracking-tight">
        {labels.library.title}
      </h1>

      <section className="space-y-3">
        <ShelfHeading title={labels.library.followedShows} />
        {shows.length > 0 ? (
          <Shelf>
            {shows.map((s) => (
              <ShowCard key={s.id} show={s} />
            ))}
          </Shelf>
        ) : (
          <p className="text-muted-foreground text-sm">
            {q ? labels.noResults : labels.library.emptyShows}
          </p>
        )}
      </section>

      <section className="space-y-1">
        <ShelfHeading title={labels.library.continueListening} />
        {inProgress.length > 0 ? (
          inProgress.map((e) => <EpisodeRow key={e.id} episode={e} showCover />)
        ) : (
          <p className="text-muted-foreground text-sm">
            {q ? labels.noResults : labels.library.emptyProgress}
          </p>
        )}
      </section>
    </div>
  )
}
