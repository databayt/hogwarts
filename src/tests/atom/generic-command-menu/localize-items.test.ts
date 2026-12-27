// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { describe, expect, it } from "vitest"

import { platformSearchConfig } from "@/components/atom/generic-command-menu/platform-config"
import { saasSearchConfig } from "@/components/atom/generic-command-menu/saas-config"
import { saasMarketingSearchConfig } from "@/components/atom/generic-command-menu/saas-marketing-config"
import { schoolMarketingSearchConfig } from "@/components/atom/generic-command-menu/school-marketing-config"
import {
  filterByQuery,
  localizeItems,
} from "@/components/atom/generic-command-menu/utils"
import ar from "@/components/internationalization/ar.json"
import en from "@/components/internationalization/en.json"

// The school dashboard's pages come from the sidebar, already translated.
const items = [
  ...schoolMarketingSearchConfig.navigation!,
  ...schoolMarketingSearchConfig.actions!,
  ...saasMarketingSearchConfig.navigation!,
  ...saasMarketingSearchConfig.actions!,
  ...saasSearchConfig.navigation!,
  ...saasSearchConfig.actions!,
  ...platformSearchConfig.actions!,
]

describe("spotlight items in Arabic", () => {
  it("gives every static item and crumb an Arabic title", () => {
    for (const item of localizeItems(items, ar.commandMenu)) {
      expect(item.title, item.id).toMatch(/[\u0600-\u06FF]/)
      for (const crumb of item.breadcrumb ?? [])
        expect(crumb, item.id).toMatch(/[\u0600-\u06FF]/)
    }
  })

  it("keeps the English titles unchanged", () => {
    expect(localizeItems(items, en.commandMenu).map((i) => i.title)).toEqual(
      items.map((i) => i.title)
    )
  })

  it("finds a page by its Arabic name, without hamza, or its English name", () => {
    const list = localizeItems(
      schoolMarketingSearchConfig.navigation!,
      ar.commandMenu
    )
    const ids = (q: string) => filterByQuery(list, q).map((i) => i.id)
    expect(ids("القبول")).toEqual(["admissions"])
    expect(ids("الاكاديمي")).toEqual(["academic"])
    expect(ids("Admissions")).toEqual(["admissions"])
  })
})
