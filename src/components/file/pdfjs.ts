// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// Lazily load pdf.js once per page and wire up its worker. The worker is
// emitted as a same-origin static asset (CSP worker-src 'self') via the
// `new URL(..., import.meta.url)` pattern, so no CDN/inline-worker is needed.
let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null

export function loadPdfjs(): Promise<typeof import("pdfjs-dist")> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString()
      return pdfjs
    })
  }
  return pdfjsPromise
}
