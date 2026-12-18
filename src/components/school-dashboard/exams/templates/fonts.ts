// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Shared font registration for @react-pdf templates.
 * Call ensureFontsRegistered() before rendering any Document.
 */

import { Font } from "@react-pdf/renderer"

let registered = false

/**
 * Served from our own /public on the server and /fonts/pdf/ in the browser,
 * never a pinned fonts.gstatic.com file: Google deletes old versions, and one
 * 404 stops the whole PDF from rendering.
 */
export function pdfFontSrc(family: string, weight: number): string {
  const address = `/fonts/pdf/${family.toLowerCase()}-${weight}.ttf`
  if (typeof window !== "undefined") return address
  return process.cwd() + "/public" + address
}

export function ensureFontsRegistered() {
  if (registered) return
  registered = true

  for (const family of ["Rubik", "Inter"]) {
    Font.register({
      family,
      fonts: [400, 500, 700].map((fontWeight) => ({
        src: pdfFontSrc(family, fontWeight),
        fontWeight,
      })),
    })
  }

  Font.registerHyphenationCallback((word) => [word])
}
