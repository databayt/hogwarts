// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { notFound, redirect } from "next/navigation"

import type { Locale } from "@/components/internationalization/config"

import * as core from "./core"
import type { CoreResult } from "./types"
import { getWebViewer } from "./viewer"

/**
 * Resolve the web viewer and run one read; the shape every magazine page
 * shares. No member session → the unauthorized page; a missing or foreign id
 * → 404 (never a hint that another school's issue exists).
 */
export async function loadForPage<T>(
  lang: Locale,
  run: (
    viewer: NonNullable<Awaited<ReturnType<typeof getWebViewer>>>
  ) => Promise<CoreResult<T>>
): Promise<T> {
  const viewer = await getWebViewer()
  if (!viewer) redirect(`/${lang}/unauthorized`)
  const result = await run(viewer)
  if (!result.ok) {
    if (result.error === "NOT_FOUND") notFound()
    redirect(`/${lang}/unauthorized`)
  }
  return result.data
}

export { core }
