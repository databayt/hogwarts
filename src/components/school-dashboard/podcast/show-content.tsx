// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { ShowView } from "./listener/show-view"
import { core, loadForPage } from "./load"

export default async function PodcastShowContent({
  lang,
  showId,
}: {
  lang: Locale
  showId: string
}) {
  const data = await loadForPage(lang, (v) => core.readShow(v, showId, lang))
  return <ShowView data={data} />
}
