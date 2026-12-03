// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { IssueView } from "./listener/issue-view"
import { core, loadForPage } from "./load"

export default async function MagazineIssueContent({
  lang,
  issueId,
}: {
  lang: Locale
  issueId: string
}) {
  const issue = await loadForPage(lang, (v) => core.readIssue(v, issueId))
  return <IssueView issue={issue} />
}
