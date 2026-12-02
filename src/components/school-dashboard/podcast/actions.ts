// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use server"

// Thin wrappers: resolve the viewer from the session, delegate to ./core. No
// action takes an identity argument, and this file exports only async actions.
import { refreshPage } from "@/lib/refresh-page"

import * as core from "./core"
import type { Lang } from "./queries"
import type { CoreResult } from "./types"
import { getWebViewer } from "./viewer"

const PODCAST_PATH = "/podcast"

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
  if (result.ok && opts.refresh) refreshPage(PODCAST_PATH)
  return result
}

// Listener
export async function followShow(showId: string, follow: boolean) {
  return withViewer((v) => core.setFollow(v, showId, { follow }))
}

export async function saveEpisodeProgress(
  episodeId: string,
  positionSec: number,
  completed: boolean
) {
  return withViewer((v) =>
    core.saveProgress(v, episodeId, { positionSec, completed })
  )
}

export async function refreshEpisodeSource(episodeId: string, lang?: Lang) {
  // A signed URL expires; the player asks for a fresh one on error.
  return withViewer((v) => core.readEpisode(v, episodeId, lang))
}

// Manager
export async function requestPodcastUpload(input: {
  kind: "media" | "cover"
  filename: string
  contentType: string
  size: number
}) {
  return withViewer((v) => core.presignPodcastUpload(v, input))
}

export async function createPodcastShow(input: unknown) {
  return withViewer((v) => core.createShow(v, input), { refresh: true })
}

export async function updatePodcastShow(showId: string, input: unknown) {
  return withViewer((v) => core.updateShow(v, showId, input), { refresh: true })
}

export async function deletePodcastShow(showId: string) {
  return withViewer((v) => core.deleteShow(v, showId), { refresh: true })
}

export async function createPodcastEpisode(input: unknown) {
  return withViewer((v) => core.createEpisode(v, input), { refresh: true })
}

export async function updatePodcastEpisode(episodeId: string, input: unknown) {
  return withViewer((v) => core.updateEpisode(v, episodeId, input), {
    refresh: true,
  })
}

export async function deletePodcastEpisode(episodeId: string) {
  return withViewer((v) => core.deleteEpisode(v, episodeId), { refresh: true })
}

export async function publishPodcastEpisode(
  episodeId: string,
  publish: boolean
) {
  return withViewer((v) => core.setEpisodePublished(v, episodeId, publish), {
    refresh: true,
  })
}
