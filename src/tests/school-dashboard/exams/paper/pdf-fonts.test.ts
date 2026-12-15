// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { pdfFontSrc } from "@/components/school-dashboard/exams/templates/fonts"

// hogwarts#626: a font that 404s stops the exam paper PDF from rendering.
describe("exam paper fonts", () => {
  for (const family of ["Rubik", "Inter"])
    for (const weight of [400, 500, 700])
      it(`${family} ${weight} is a TrueType file we serve ourselves`, () => {
        const src = pdfFontSrc(family, weight)
        expect(src.startsWith("/fonts/")).toBe(true)
        const file = readFileSync(path.join(process.cwd(), "public", src))
        expect(file.readUInt32BE(0)).toBe(0x00010000)
      })
})
