// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// Client-side helpers for the issue editor. Browser-only (canvas, pdf.js).

import { loadPdfjs } from "@/components/file/pdfjs"
import { putWithProgress } from "@/components/school-dashboard/podcast/manage/client"

import { fitPdfPage, PDF_JPEG_QUALITY, PDF_LONG_SIDE_PX } from "../pages"

export { putWithProgress }

/** The pixel size of an image file. */
export async function readImageSize(
  file: Blob
): Promise<{ width: number; height: number } | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("image"))
      img.src = url
    })
    return { width: img.naturalWidth, height: img.naturalHeight }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

export interface RenderedPdfPage {
  index: number
  total: number
  blob: Blob
  width: number
  height: number
}

/**
 * Render a PDF to JPEG pages, one at a time (the long side `longSide` px, quality
 * 0.85). An async generator, so the caller uploads page N while the next renders
 * and only one canvas is alive.
 */
export async function* renderPdfPages(
  file: File,
  opts: { longSide?: number; quality?: number } = {}
): AsyncGenerator<RenderedPdfPage> {
  const pdfjs = await loadPdfjs()
  const data = await file.arrayBuffer()
  const task = pdfjs.getDocument({ data })
  const pdf = await task.promise
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const size = fitPdfPage(
        base.width,
        base.height,
        opts.longSide ?? PDF_LONG_SIDE_PX
      )
      const viewport = page.getViewport({ scale: size.scale })
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("canvas")
      // A PDF page is transparent where nothing is drawn; JPEG would turn it black.
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, viewport }).promise
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("toBlob"))),
          "image/jpeg",
          opts.quality ?? PDF_JPEG_QUALITY
        )
      )
      page.cleanup()
      canvas.width = canvas.height = 0
      yield {
        index: n - 1,
        total: pdf.numPages,
        blob,
        width: size.width,
        height: size.height,
      }
    }
  } finally {
    void task.destroy()
  }
}
