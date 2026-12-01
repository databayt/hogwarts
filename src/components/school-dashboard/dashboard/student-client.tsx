"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import type { QuickLookData } from "./actions"
import { InvoiceHistorySection } from "./invoice-history-section"
import { QuickLookSection } from "./quick-look-section"
import { ResourceUsageSection } from "./resource-usage-section"
import type { StudentDashboardData } from "./types"
import type { WeatherData } from "./weather-actions"

// ============================================================================
// TYPES
// ============================================================================

export interface StudentDashboardClientProps {
  locale: string
  subdomain: string
  data: StudentDashboardData
  quickLookData?: QuickLookData
  weatherData?: WeatherData | null
}

// ============================================================================
// MAIN CLIENT COMPONENT
// ============================================================================

export function StudentDashboardClient({
  locale,
  subdomain,
  data,
  quickLookData,
  weatherData,
}: StudentDashboardClientProps) {
  return (
    <div className="space-y-8">
      {/* ============ TOP HERO SECTION (Unified Order) ============ */}
      <div className="space-y-6">
        {/* The day's classes are not here: `today-timetable.tsx` draws them
            once, above every section, at every width (content.tsx). The
            Today card and the classes-today tile that stood below were its
            desktop stand-ins and went on 2026-11-11. */}
        {/* Section 2, the Quick Look row of announcements / events /
            notifications / messages, is still hidden. Restore by
            un-commenting here and passing `quickLookData` from
            `student.tsx`. */}
        {/* <QuickLookSection
          locale={locale}
          subdomain={subdomain}
          data={quickLookData}
        /> */}

        {/* Section 4, the Academic Performance charts, is hidden: their grades,
            class average and attendance were hand-written placeholders, so
            every student saw the same invented figures. Restore
            `<ChartSection role="STUDENT" />` (from `./lazy-charts`) once a
            query supplies the student's own grades and attendance. */}

        {/* Section 5: Resource Usage */}
        <ResourceUsageSection role="STUDENT" />

        {/* Section 6: Invoice History */}
        <InvoiceHistorySection role="STUDENT" />
      </div>
    </div>
  )
}
