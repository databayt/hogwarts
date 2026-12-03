// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { ShelfView } from "./listener/shelf-view"
import { core, loadForPage } from "./load"
import { canManageMagazine } from "./permissions"
import { getWebViewer } from "./viewer"

export default async function MagazineShelfContent({ lang }: { lang: Locale }) {
  const [data, viewer] = await Promise.all([
    loadForPage(lang, (v) => core.readShelf(v)),
    getWebViewer(),
  ])
  return <ShelfView data={data} canManage={canManageMagazine(viewer?.role)} />
}
