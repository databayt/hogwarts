// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

import { core, loadForPage } from "./load"
import { ManageIssues } from "./manage/tables"

export default async function MagazineManageContent({
  lang,
}: {
  lang: Locale
}) {
  const data = await loadForPage(lang, (v) => core.manageListIssues(v))
  return <ManageIssues issues={data.issues} nextNumber={data.nextNumber} />
}
