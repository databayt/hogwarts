// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { core, loadForPage } from "./load"
import { ManageShows } from "./manage/tables"

export default async function PodcastManageContent({ lang }: { lang: Locale }) {
  const shows = await loadForPage(lang, (v) => core.manageListShows(v))
  return <ManageShows shows={shows} />
}
