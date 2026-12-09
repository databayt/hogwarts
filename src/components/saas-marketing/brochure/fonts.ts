// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import localFont from "next/font/local"

// The databayt company profile's pairing (marketing src/components/marketing/profile/
// fonts.ts): Bricolage Grotesque for display, Figtree for body, IBM Plex Sans Arabic
// for Arabic. All OFL, so they are committed here and the PDF may embed them.
// Self-hosted because next/font/google fails under this app's Turbopack ("Can't
// resolve '@vercel/turbopack-next/internal/font/google/font'"). The server page sets
// the variables; the sheets read --bro-display, --bro-body and --bro-arabic.
const bricolage = localFont({
  src: "./fonts/bricolage-latin.woff2",
  weight: "200 800",
  display: "swap",
  preload: false,
  variable: "--bro-display",
})
const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  weight: "300 900",
  display: "swap",
  preload: false,
  variable: "--bro-body",
})
const plexArabic = localFont({
  src: [
    { path: "./fonts/plex-arabic-300.woff2", weight: "300" },
    { path: "./fonts/plex-arabic-400.woff2", weight: "400" },
    { path: "./fonts/plex-arabic-500.woff2", weight: "500" },
    { path: "./fonts/plex-arabic-600.woff2", weight: "600" },
    { path: "./fonts/plex-arabic-700.woff2", weight: "700" },
  ],
  display: "swap",
  preload: false,
  variable: "--bro-arabic",
})

export const brochureFontClass = [bricolage, figtree, plexArabic]
  .map((f) => f.variable)
  .join(" ")
