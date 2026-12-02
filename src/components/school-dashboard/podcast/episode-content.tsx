// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { EpisodeView } from "./listener/episode-view"
import { core, loadForPage } from "./load"

export default async function PodcastEpisodeContent({
  lang,
  episodeId,
}: {
  lang: Locale
  episodeId: string
}) {
  const data = await loadForPage(lang, (v) =>
    core.readEpisode(v, episodeId, lang)
  )
  return <EpisodeView data={data} />
}
