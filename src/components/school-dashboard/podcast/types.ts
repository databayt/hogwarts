// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { UserRole } from "@prisma/client"

/** Who is asking — resolved by the caller (web session or mobile token). */
export interface PodcastViewer {
  userId: string
  schoolId: string
  role: UserRole
}

export type MediaType = "AUDIO" | "VIDEO"

export interface EpisodeProgress {
  positionSec: number
  completed: boolean
}

/** The wire shape of a show — web and `/api/mobile/podcast/*` (camelCase). */
export interface ShowDTO {
  id: string
  title: string
  author: string
  description: string | null
  coverUrl: string | null
  accentColor: string
  category: string | null
  cadence: string | null
  episodeCount: number
  latestPublishedAt: string | null
}

/** The wire shape of an episode. `coverUrl` falls back to the show's. */
export interface EpisodeDTO {
  id: string
  showId: string
  showTitle: string
  /** The show's accent, for tiles when the episode has no cover. */
  showAccentColor: string
  title: string
  description: string | null
  mediaUrl: string
  mediaType: MediaType
  durationSec: number
  coverUrl: string | null
  publishedAt: string | null
  progress: EpisodeProgress | null
}

export interface HomeDTO {
  upNext: EpisodeDTO | null
  shows: ShowDTO[]
  latest: EpisodeDTO[]
}

export interface ShowPageDTO {
  show: ShowDTO
  episodes: EpisodeDTO[]
  isFollowing: boolean
}

export interface EpisodePageDTO {
  episode: EpisodeDTO
  show: ShowDTO
}

export interface LibraryDTO {
  shows: ShowDTO[]
  inProgress: EpisodeDTO[]
}

/** Manager rows (the admin tables) — a superset of the listener shapes. */
export interface ManageShowRow extends ShowDTO {
  published: boolean
  order: number
  followerCount: number
}

export interface ManageEpisodeRow extends EpisodeDTO {
  status: "DRAFT" | "PUBLISHED"
  sizeBytes: number | null
  createdAt: string
}

export type CoreResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: CoreErrorCode; message?: string }

export type CoreErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "QUOTA_EXCEEDED"
  | "UNKNOWN"
