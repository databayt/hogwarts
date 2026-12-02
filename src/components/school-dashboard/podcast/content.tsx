// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { HomeView } from "./listener/home-view"
import { core, loadForPage } from "./load"

export default async function PodcastHomeContent({ lang }: { lang: Locale }) {
  const data = await loadForPage(lang, (v) => core.readHome(v, lang))
  return <HomeView data={data} />
}
