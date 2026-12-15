import * as React from "react"
import { describe, expect, it, vi } from "vitest"

// Capture the element tree handed to react-pdf instead of rendering a PDF.
const captured: { doc: any } = { doc: null }

vi.mock("@react-pdf/renderer", () => ({
  Document: "Document",
  Page: "Page",
  View: "View",
  Text: "Text",
  StyleSheet: { create: (s: unknown) => s },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
  pdf: (doc: any) => {
    captured.doc = doc
    return { toBlob: async () => new Blob(["pdf"]) }
  },
}))

import { generateAttendancePDF } from "@/components/school-dashboard/attendance/reports/pdf-generator"

function flatten(style: any): Record<string, any> {
  if (!style) return {}
  if (Array.isArray(style)) {
    return style.reduce((acc, s) => ({ ...acc, ...flatten(s) }), {})
  }
  return style
}

/** Find the font family each text node would be drawn with (inherited). */
function collectFonts(
  node: any,
  inherited: string | undefined,
  out: { text: string; font: string | undefined }[]
) {
  if (node == null || typeof node === "boolean") return
  if (Array.isArray(node)) {
    node.forEach((n) => collectFonts(n, inherited, out))
    return
  }
  if (typeof node === "string" || typeof node === "number") {
    out.push({ text: String(node), font: inherited })
    return
  }
  if (!React.isValidElement(node)) return
  const el: any = node
  if (typeof el.type === "function") {
    collectFonts(el.type(el.props), inherited, out)
    return
  }
  const font = flatten(el.props.style).fontFamily ?? inherited
  collectFonts(el.props.children, font, out)
}

describe("attendance report PDF - Arabic names on the English page", () => {
  it("draws Arabic student and class names with an Arabic-capable font", async () => {
    await generateAttendancePDF({
      records: [
        {
          id: "1",
          date: "2026-12-01T00:00:00.000Z",
          studentName: "محمد عبدالله",
          className: "الصف الأول",
          status: "PRESENT",
          method: "MANUAL",
        },
      ],
      stats: null,
      dateRange: { from: new Date("2026-12-01"), to: new Date("2026-12-10") },
      locale: "en",
    })

    const out: { text: string; font: string | undefined }[] = []
    collectFonts(captured.doc, undefined, out)

    for (const name of ["محمد عبدالله", "الصف الأول"]) {
      const hit = out.find((o) => o.text === name)
      expect(hit, `${name} should be rendered`).toBeTruthy()
      // Helvetica (the English default) has no Arabic glyphs -> garbled text.
      expect(hit!.font).toBe("Rubik")
    }
  })
})
