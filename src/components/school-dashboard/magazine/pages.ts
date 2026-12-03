// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Pure helpers of the magazine: no db, no storage, no pdf.js. Kept apart so the
 * unit tests import them without loading a server module or the PDF engine.
 */

/** The long side, in pixels, a PDF page is rendered to before upload. */
export const PDF_LONG_SIDE_PX = 1600
export const PDF_JPEG_QUALITY = 0.85

export interface PdfPageSize {
  /** The pdf.js viewport scale to render at (relative to a 1:1 / 72 dpi page). */
  scale: number
  /** The canvas size in whole pixels; the long side equals `longSide`. */
  width: number
  height: number
}

/**
 * The scale and canvas size that put a PDF page's LONG side at `longSide`
 * pixels, whatever its orientation or user unit. `widthPt` / `heightPt` are the
 * page's size at scale 1 (what `page.getViewport({ scale: 1 })` reports).
 */
export function fitPdfPage(
  widthPt: number,
  heightPt: number,
  longSide: number = PDF_LONG_SIDE_PX
): PdfPageSize {
  if (
    !Number.isFinite(widthPt) ||
    !Number.isFinite(heightPt) ||
    widthPt <= 0 ||
    heightPt <= 0
  ) {
    throw new RangeError("page size must be positive")
  }
  const scale = longSide / Math.max(widthPt, heightPt)
  return {
    scale,
    width: Math.max(1, Math.round(widthPt * scale)),
    height: Math.max(1, Math.round(heightPt * scale)),
  }
}

/**
 * Pages in reading order with a contiguous 0..n-1 `order`. A page without an
 * `order` goes after those that have one; ties keep their input order.
 */
export function normalizePageOrder<T extends { order?: number | null }>(
  pages: readonly T[]
): (Omit<T, "order"> & { order: number })[] {
  return pages
    .map((page, index) => ({ page, index }))
    .sort((a, b) => {
      const ao = a.page.order ?? Number.POSITIVE_INFINITY
      const bo = b.page.order ?? Number.POSITIVE_INFINITY
      if (ao !== bo) return ao < bo ? -1 : 1
      return a.index - b.index
    })
    .map(({ page }, order) => ({ ...page, order }))
}

export interface IssueStats {
  pageCount: number
  gameCount: number
  sectionCount: number
}

/** Pages, games (kind GAME) and distinct sections (blank ones do not count). */
export function issueStats(
  pages: readonly { kind: "PAGE" | "GAME"; section?: string | null }[]
): IssueStats {
  const sections = new Set<string>()
  let gameCount = 0
  for (const p of pages) {
    if (p.kind === "GAME") gameCount++
    const s = p.section?.trim()
    if (s) sections.add(s)
  }
  return {
    pageCount: pages.length,
    gameCount,
    sectionCount: sections.size,
  }
}

/** The web `[page]` URL segment is 1-based; this clamps it to a 0-based index. */
export function pageIndexFromParam(
  param: string | undefined,
  pageCount: number
): number {
  const n = Number.parseInt(param ?? "", 10)
  if (!Number.isFinite(n) || n < 1) return 0
  return Math.min(n - 1, Math.max(0, pageCount - 1))
}
