// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { LibraryView } from "./listener/library-view"
import { core, loadForPage } from "./load"

export default async function PodcastLibraryContent({
  lang,
}: {
  lang: Locale
}) {
  const data = await loadForPage(lang, (v) => core.readLibrary(v, lang))
  return <LibraryView data={data} />
}
