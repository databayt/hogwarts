// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useEffect } from "react"

import { setReportDigest } from "./context"

/**
 * For an error boundary (`error.tsx`) that shows the reader a reference:
 * hands the same digest to the report collector so a report sent from this
 * page carries it. One line in the boundary; see context.ts for how it expires.
 */
export function useReportDigest(error: { digest?: string }): void {
  useEffect(() => {
    setReportDigest(error.digest)
  }, [error])
}
