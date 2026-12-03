// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { ReaderView } from "./listener/reader"
import { core, loadForPage } from "./load"
import { pageIndexFromParam } from "./pages"

export default async function MagazineReaderContent({
  lang,
  issueId,
  page,
}: {
  lang: Locale
  issueId: string
  page: string
}) {
  const issue = await loadForPage(lang, (v) => core.readIssue(v, issueId))
  return (
    <ReaderView
      issue={issue}
      startIndex={pageIndexFromParam(page, issue.pages.length)}
    />
  )
}
