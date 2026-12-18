// @vitest-environment node
// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { Document, Page, renderToBuffer, Text } from "@react-pdf/renderer"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  ensureFontsRegistered,
  pdfFontSrc,
} from "@/components/school-dashboard/exams/templates/fonts"

// hogwarts#629: Google deletes old font versions, and one 404 stops the whole PDF.
const FILES = [
  ...["certificate", "report-card", "receipt", "transcript", "id-card"].map(
    (f) => `src/components/file/generate/${f}.tsx`
  ),
  "src/components/file/generate/invoice.tsx",
  "src/components/file/export/pdf-generator.tsx",
  "src/components/school-dashboard/timetable/export/timetable-pdf.tsx",
]

afterEach(() => vi.unstubAllGlobals())

describe("PDF fonts are our own files", () => {
  for (const file of FILES)
    it(`${path.basename(file)} uses the shared fonts, no pinned Google Rubik or Inter`, () => {
      const code = readFileSync(path.join(process.cwd(), file), "utf8")
      expect(code).not.toMatch(/fonts\.gstatic\.com\/s\/(rubik|inter)\//)
      expect(code).toMatch(/^ensureFontsRegistered\(\)$/m)
      expect(code).not.toMatch(/family: "(Rubik|Inter)"/)
    })

  it("every template loads: a Font.register left without its import throws here", async () => {
    await Promise.all([
      import("@/components/file/generate/certificate"),
      import("@/components/file/generate/report-card"),
      import("@/components/file/generate/receipt"),
      import("@/components/file/generate/transcript"),
      import("@/components/file/generate/id-card"),
      import("@/components/file/generate/invoice"),
      import("@/components/file/export/pdf-generator"),
      import("@/components/school-dashboard/timetable/export/timetable-pdf"),
    ])
  })

  it("on the server a font is a file on disk: /fonts is an address only a browser can open", () => {
    expect(existsSync(pdfFontSrc("Rubik", 700))).toBe(true)
  })

  it("in a browser a font is an address on our own site", () => {
    vi.stubGlobal("window", {})
    expect(pdfFontSrc("Rubik", 700)).toBe("/fonts/pdf/rubik-700.ttf")
  })

  it("the server renders Arabic and English, normal and bold, with no network", async () => {
    // react-pdf loads its own layout engine from a data: address; that is not the network.
    const realFetch = globalThis.fetch
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("data:"))
        throw new Error(`the PDF asked the network for ${url}`)
      return realFetch(url, init)
    })
    ensureFontsRegistered()
    const pdf = await renderToBuffer(
      <Document>
        <Page>
          <Text style={{ fontFamily: "Rubik", fontWeight: "bold" }}>شهادة</Text>
          <Text style={{ fontFamily: "Rubik" }}>تقرير</Text>
          <Text style={{ fontFamily: "Inter", fontWeight: "bold" }}>Report</Text>
          <Text style={{ fontFamily: "Inter" }}>Card</Text>
        </Page>
      </Document>
    )
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF")
  })
})
