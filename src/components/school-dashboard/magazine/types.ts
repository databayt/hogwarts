// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { UserRole } from "@prisma/client"

/** Who is asking — resolved by the caller (web session or mobile token). */
export interface MagazineViewer {
  userId: string
  schoolId: string
  role: UserRole
}

export type PageKind = "PAGE" | "GAME"
export type IssueStatus = "DRAFT" | "PUBLISHED"

/** The wire shape of an issue in a list — web and `/api/mobile/magazine` (camelCase). */
export interface IssueSummaryDTO {
  id: string
  number: number
  title: string
  /** Signed (48 h) or an https URL; the first page's image when no cover is set. */
  coverUrl: string | null
  accentColor: string
  publishedAt: string | null
  pageCount: number
  gameCount: number
  /** 0-based index of the last page THIS viewer opened; null = never opened. */
  lastPage: number | null
  /** True once the viewer has opened the issue (a MagazineRead row exists). */
  isRead: boolean
}

export interface IssuePageDTO {
  id: string
  /** 0-based position; the web URL segment is `order + 1`. */
  order: number
  imageUrl: string | null
  width: number | null
  height: number | null
  section: string | null
  title: string | null
  summary: string | null
  kind: PageKind
}

export interface IssueDetailDTO extends IssueSummaryDTO {
  editorLetter: string | null
  /** The original PDF, signed (48 h, as an attachment); null when none. */
  pdfUrl: string | null
  pages: IssuePageDTO[]
}

export interface ShelfDTO {
  latest: IssueSummaryDTO | null
  archive: IssueSummaryDTO[]
}

/** Manager list row. */
export interface ManageIssueRow {
  id: string
  number: number
  title: string
  status: IssueStatus
  pageCount: number
  publishedAt: string | null
  createdAt: string
  coverUrl: string | null
}

export interface ManageListDTO {
  issues: ManageIssueRow[]
  nextNumber: number
}

/** One page as the editor holds it: the raw key to save and a URL to preview. */
export interface ManagePageRow {
  id: string
  order: number
  imageKey: string | null
  imageUrl: string | null
  previewUrl: string | null
  width: number | null
  height: number | null
  section: string | null
  title: string | null
  summary: string | null
  kind: PageKind
}

export interface ManageIssueDetail {
  id: string
  number: number
  title: string
  editorLetter: string | null
  accentColor: string
  status: IssueStatus
  coverKey: string | null
  pdfKey: string | null
  pages: ManagePageRow[]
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
