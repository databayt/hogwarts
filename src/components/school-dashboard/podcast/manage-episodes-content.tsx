// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { core, loadForPage } from "./load"
import { ManageEpisodes } from "./manage/tables"

export default async function PodcastManageEpisodesContent({
  lang,
}: {
  lang: Locale
}) {
  const [shows, episodes] = await Promise.all([
    loadForPage(lang, (v) => core.manageListShows(v)),
    loadForPage(lang, (v) => core.manageListEpisodes(v)),
  ])
  return <ManageEpisodes shows={shows} episodes={episodes} />
}
