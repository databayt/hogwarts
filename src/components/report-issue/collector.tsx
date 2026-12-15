// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import * as React from "react"
import { usePathname } from "next/navigation"

import { installReportCollector, recordPage } from "./context"

/**
 * Mounted once in the root client layout. Starts the report collector (see
 * context.ts) and notes each page the visitor lands on. Renders nothing.
 */
export function ReportCollector(): null {
  const pathname = usePathname()

  React.useEffect(() => {
    installReportCollector()
  }, [])

  React.useEffect(() => {
    if (pathname) recordPage(pathname)
  }, [pathname])

  return null
}
