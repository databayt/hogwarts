// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { UserRole } from "@prisma/client"

/**
 * Manage (shows, episodes, publish): the roles that may author school-wide
 * content, as announcements allows its admin tier. A TEACHER may not: the
 * radio speaks for the whole school.
 */
export const MANAGE_ROLES: readonly UserRole[] = [
  "DEVELOPER",
  "ADMIN",
  "STAFF",
] as const

/** Listen: every signed-in member of the school. */
export const LISTEN_ROLES: readonly UserRole[] = [
  "DEVELOPER",
  "ADMIN",
  "TEACHER",
  "STAFF",
  "ACCOUNTANT",
  "STUDENT",
  "GUARDIAN",
  "USER",
] as const

export type PodcastAction = "listen" | "manage"

export function canManagePodcast(role: UserRole | string | null | undefined) {
  return !!role && (MANAGE_ROLES as readonly string[]).includes(role)
}

export function canListenPodcast(role: UserRole | string | null | undefined) {
  return !!role && (LISTEN_ROLES as readonly string[]).includes(role)
}

export function checkPodcastPermission(
  role: UserRole | string | null | undefined,
  action: PodcastAction
): boolean {
  return action === "manage" ? canManagePodcast(role) : canListenPodcast(role)
}

/** Types an episode may be uploaded as. */
export const ALLOWED_MEDIA_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/x-m4a",
  "audio/ogg",
  "audio/wav",
  "video/mp4",
] as const

/** 5 GB: the S3 single-PUT ceiling, matching the lesson-video cap. */
export const MAX_MEDIA_BYTES = 5 * 1024 * 1024 * 1024
/** Cover images. */
export const MAX_COVER_BYTES = 10 * 1024 * 1024
export const ALLOWED_COVER_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const

export function mediaTypeOfMime(mime: string): "AUDIO" | "VIDEO" {
  return mime.startsWith("video/") ? "VIDEO" : "AUDIO"
}
