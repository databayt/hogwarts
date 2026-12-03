// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use server"

// Thin wrappers: resolve the viewer from the session, delegate to ./core. No
// action takes an identity argument, and this file exports only async actions.
import { refreshPage } from "@/lib/refresh-page"

import * as core from "./core"
import type { CoreResult } from "./types"
import { getWebViewer } from "./viewer"

const MAGAZINE_PATH = "/magazine"

const unauthorized = (): CoreResult<never> => ({
  ok: false,
  error: "FORBIDDEN",
})

async function withViewer<T>(
  run: (
    viewer: NonNullable<Awaited<ReturnType<typeof getWebViewer>>>
  ) => Promise<CoreResult<T>>,
  opts: { refresh?: boolean } = {}
): Promise<CoreResult<T>> {
  const viewer = await getWebViewer()
  if (!viewer) return unauthorized()
  const result = await run(viewer)
  if (result.ok && opts.refresh) refreshPage(MAGAZINE_PATH)
  return result
}

// Reader
export async function saveMagazineProgress(issueId: string, lastPage: number) {
  return withViewer((v) => core.saveRead(v, issueId, { lastPage }))
}

// Manager
export async function requestMagazineUpload(input: {
  issueId: string
  kind: "page" | "cover" | "pdf"
  filename: string
  contentType: string
  size: number
}) {
  return withViewer((v) => core.presignMagazineUpload(v, input))
}

export async function getMagazineIssueForEdit(issueId: string) {
  return withViewer((v) => core.manageGetIssue(v, issueId))
}

export async function createMagazineIssue(input: unknown) {
  return withViewer((v) => core.createIssue(v, input), { refresh: true })
}

export async function updateMagazineIssue(issueId: string, input: unknown) {
  return withViewer((v) => core.updateIssue(v, issueId, input), {
    refresh: true,
  })
}

export async function deleteMagazineIssue(issueId: string) {
  return withViewer((v) => core.deleteIssue(v, issueId), { refresh: true })
}

export async function publishMagazineIssue(issueId: string, publish: boolean) {
  return withViewer((v) => core.setIssuePublished(v, issueId, publish), {
    refresh: true,
  })
}
