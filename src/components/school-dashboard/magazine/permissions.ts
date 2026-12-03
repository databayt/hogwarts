// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { UserRole } from "@prisma/client"

/**
 * Manage (issues, pages, publish): the roles that may author school-wide
 * content, the same tier as the podcast. A TEACHER may not: the magazine speaks
 * for the whole school.
 */
export const MANAGE_ROLES: readonly UserRole[] = [
  "DEVELOPER",
  "ADMIN",
  "STAFF",
] as const

/** Read: every signed-in member of the school. */
export const READ_ROLES: readonly UserRole[] = [
  "DEVELOPER",
  "ADMIN",
  "TEACHER",
  "STAFF",
  "ACCOUNTANT",
  "STUDENT",
  "GUARDIAN",
  "USER",
] as const

export type MagazineAction = "read" | "manage"

export function canManageMagazine(role: UserRole | string | null | undefined) {
  return !!role && (MANAGE_ROLES as readonly string[]).includes(role)
}

export function canReadMagazine(role: UserRole | string | null | undefined) {
  return !!role && (READ_ROLES as readonly string[]).includes(role)
}

export function checkMagazinePermission(
  role: UserRole | string | null | undefined,
  action: MagazineAction
): boolean {
  return action === "manage" ? canManageMagazine(role) : canReadMagazine(role)
}

export type UploadKind = "page" | "cover" | "pdf"

export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const
export const ALLOWED_PDF_TYPES = ["application/pdf"] as const

/** A page image (a rendered PDF page is ~0.5 MB; a camera photo up to 10 MB). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
/** The original PDF. */
export const MAX_PDF_BYTES = 100 * 1024 * 1024
/** Pages in one issue. */
export const MAX_PAGES = 200
