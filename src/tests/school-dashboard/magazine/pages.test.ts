// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// The magazine's pure helpers: PDF page sizing, page order, stats, URL param.
// Invented data only (public repo).

import { describe, expect, it } from "vitest"

import {
  fitPdfPage,
  issueStats,
  normalizePageOrder,
  pageIndexFromParam,
  PDF_LONG_SIDE_PX,
} from "@/components/school-dashboard/magazine/pages"

describe("fitPdfPage", () => {
  it("puts a portrait A4's long side at 1600px", () => {
    const size = fitPdfPage(595, 842)
    expect(size.height).toBe(1600)
    expect(size.width).toBe(Math.round((595 * 1600) / 842))
    expect(size.scale).toBeCloseTo(1600 / 842, 6)
  })

  it("puts a landscape page's width at 1600px", () => {
    const size = fitPdfPage(842, 595)
    expect(size.width).toBe(1600)
    expect(size.height).toBe(Math.round((595 * 1600) / 842))
  })

  it("scales a small page up and a huge one down to the same long side", () => {
    expect(fitPdfPage(100, 200).height).toBe(PDF_LONG_SIDE_PX)
    expect(fitPdfPage(10000, 5000).width).toBe(PDF_LONG_SIDE_PX)
  })

  it("honours another long side and keeps a square square", () => {
    const size = fitPdfPage(300, 300, 800)
    expect(size).toMatchObject({ width: 800, height: 800 })
  })

  it("never returns a zero-pixel side", () => {
    expect(fitPdfPage(1, 100000).width).toBeGreaterThanOrEqual(1)
  })

  it("rejects a page with no size", () => {
    expect(() => fitPdfPage(0, 100)).toThrow(RangeError)
    expect(() => fitPdfPage(100, Number.NaN)).toThrow(RangeError)
  })
})

describe("normalizePageOrder", () => {
  it("numbers pages 0..n-1 in reading order", () => {
    const out = normalizePageOrder([
      { id: "c", order: 30 },
      { id: "a", order: 2 },
      { id: "b", order: 10 },
    ])
    expect(out.map((p) => [p.id, p.order])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ])
  })

  it("closes gaps and removes duplicates, keeping input order on a tie", () => {
    const out = normalizePageOrder([
      { id: "x", order: 5 },
      { id: "y", order: 5 },
      { id: "z", order: 0 },
    ])
    expect(out.map((p) => p.id)).toEqual(["z", "x", "y"])
    expect(out.map((p) => p.order)).toEqual([0, 1, 2])
  })

  it("puts pages without an order after the ordered ones", () => {
    const out = normalizePageOrder([
      { id: "n1" },
      { id: "o", order: 4 },
      { id: "n2", order: null },
    ])
    expect(out.map((p) => p.id)).toEqual(["o", "n1", "n2"])
  })

  it("does not mutate its input and handles an empty list", () => {
    const input = [{ id: "a", order: 9 }]
    normalizePageOrder(input)
    expect(input[0].order).toBe(9)
    expect(normalizePageOrder([])).toEqual([])
  })
})

describe("issueStats", () => {
  it("counts pages, games and distinct non-blank sections", () => {
    expect(
      issueStats([
        { kind: "PAGE", section: "Cover" },
        { kind: "PAGE", section: "Nature" },
        { kind: "GAME", section: "Nature" },
        { kind: "GAME", section: "  " },
        { kind: "PAGE", section: null },
      ])
    ).toEqual({ pageCount: 5, gameCount: 2, sectionCount: 2 })
  })
})

describe("pageIndexFromParam", () => {
  it("turns the 1-based URL segment into a clamped 0-based index", () => {
    expect(pageIndexFromParam("1", 8)).toBe(0)
    expect(pageIndexFromParam("3", 8)).toBe(2)
    expect(pageIndexFromParam("99", 8)).toBe(7)
    expect(pageIndexFromParam("0", 8)).toBe(0)
    expect(pageIndexFromParam("-4", 8)).toBe(0)
    expect(pageIndexFromParam("abc", 8)).toBe(0)
    expect(pageIndexFromParam(undefined, 8)).toBe(0)
    expect(pageIndexFromParam("5", 0)).toBe(0)
  })
})
