"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useEffect, useRef, useState } from "react"
import type { ComponentType } from "react"
import { Download } from "lucide-react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/components/internationalization/config"

import type { Dir } from "./sheet"

// A4 in CSS px (96 dpi): 210 × 297 mm.
const SHEET_W = (210 / 25.4) * 96
const SHEET_H = (297 / 25.4) * 96

// Print: only the sheets below reach the paper, one A4 page each. page.pdf() emulates
// print media, so this same CSS is what produces public/profile/*.pdf.
const PRINT_CSS = `
@media print {
  @page { size: A4; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not([data-slot="profile-print-sheet"]) { display: none !important; }
  [data-slot="profile-print-sheet"] { display: block !important; }
  [data-slot="profile-print-sheet"] > * {
    break-after: page; page-break-after: always; box-shadow: none !important;
  }
  [data-slot="profile-print-sheet"] > *:last-child { break-after: auto; page-break-after: auto; }
}
`

// A run of A4 sheets on screen (scaled to fit phones) plus a print-only copy under <body>,
// the one marketing scripts/profile-pdf.mjs turns into the downloadable PDF (point it at this app).
export function SheetBook<D>({
  lang,
  title,
  description,
  download,
  pdf,
  sheets,
  data,
  fontClass,
}: {
  lang: Locale
  title: string
  description: string
  download: string
  pdf: string
  sheets: ComponentType<{ data: D; dir: Dir; className?: string }>[]
  data: D
  /** next/font variable classes, set on both the screen and the print copy. */
  fontClass: string
}) {
  const dir: Dir = lang === "ar" ? "rtl" : "ltr"

  // The print sheets live directly under <body> so print CSS can drop everything else.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // Phones: scale the sheets down to fit the width, never scroll sideways.
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(Math.min(1, el.clientWidth / SHEET_W))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <section
      className={`${fontClass} mx-auto flex w-full max-w-6xl flex-col items-center gap-10 px-4 py-24 md:py-32`}
    >
      <style>{PRINT_CSS}</style>

      <div className="flex max-w-xl flex-col items-center gap-3 text-center">
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
          {title}
        </h1>
        <p className="text-muted-foreground">{description}</p>
        <Button asChild size="lg" className="mt-3">
          <a href={pdf} download>
            <Download />
            {download}
          </a>
        </Button>
      </div>

      <div ref={box} className="flex w-full flex-col items-center gap-8">
        {sheets.map((Sheet, i) => (
          <div
            key={i}
            dir="ltr"
            className="relative shrink-0"
            style={{ width: SHEET_W * scale, height: SHEET_H * scale }}
          >
            <div
              className="absolute start-0 top-0 origin-top-left"
              style={{
                transform: `scale(${scale})`,
                width: SHEET_W,
                height: SHEET_H,
              }}
            >
              <Sheet
                data={data}
                dir={dir}
                className="shadow-xl ring-1 ring-black/5"
              />
            </div>
          </div>
        ))}
      </div>

      {mounted &&
        createPortal(
          <div
            data-slot="profile-print-sheet"
            className={`${fontClass} hidden`}
            aria-hidden="true"
          >
            {sheets.map((Sheet, i) => (
              <Sheet key={i} data={data} dir={dir} />
            ))}
          </div>,
          document.body
        )}
    </section>
  )
}
