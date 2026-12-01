"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"

import { AreaChartStacked } from "./chart-area-stacked"
import { InteractiveBarChart } from "./chart-interactive-bar"
import { RadialTextChart } from "./chart-radial-text"
import type { AdminReadinessOverview } from "./queries"
import type { DashboardRole } from "./resource-usage-section"
import { SectionHeading } from "./section-heading"

// ============================================================================
// TYPES
// ============================================================================

export interface ChartSectionProps {
  role: DashboardRole
  className?: string
  /**
   * Real numbers for the ADMIN charts (class attendance, platform readiness,
   * how people join). Loaded on the server; when given, the ADMIN charts show
   * these (or an empty state) instead of the placeholder series.
   */
  readiness?: AdminReadinessOverview
}

// ============================================================================
// SECTION TITLES BY ROLE
// ============================================================================

function getChartSectionTitle(
  role: DashboardRole,
  dict?: Record<string, string>
): string {
  const roleKey = role.toLowerCase()
  if (dict?.[roleKey]) return dict[roleKey]

  switch (role) {
    case "STUDENT":
      return "Academic Performance"
    case "TEACHER":
      return "Teaching Analytics"
    case "GUARDIAN":
      return "Children's Progress"
    case "ACCOUNTANT":
      return "Financial Analytics"
    case "PRINCIPAL":
      return "School Analytics"
    case "ADMIN":
      return "System Analytics"
    case "STAFF":
      return "Work Analytics"
    case "DEVELOPER":
      return "Platform Analytics"
    default:
      return dict?.default || "Analytics"
  }
}

/** Empty state for a real chart with nothing to plot — never invented numbers. */
function ChartEmpty({ title, message }: { title: string; message: string }) {
  return (
    <Card className="bg-muted flex flex-col border-none shadow-none">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="text-muted-foreground flex min-h-[160px] flex-1 items-center justify-center text-center text-sm">
        {message}
      </CardContent>
    </Card>
  )
}

function ChartSectionInner({ role, className, readiness }: ChartSectionProps) {
  const { dictionary } = useDictionary()
  const { locale } = useLocale()
  const dict = dictionary?.school?.dashboard?.charts as
    | Record<string, string>
    | undefined
  const cl = dictionary?.school?.dashboard?.chartLabels as
    | Record<string, string>
    | undefined

  // Only the ADMIN charts are drawn from real numbers (class attendance,
  // platform readiness, how people join). Every other role used to get a
  // hand-written series (grades 78..88, "attendance 86%", "+5.2%") shown as if
  // it were the school's own; with no query behind them they render nothing
  // rather than an invented figure.
  if (role !== "ADMIN" || !readiness) return null
  const real = readiness

  const sectionTitle = getChartSectionTitle(role, dict)
  const roleKey = role.toLowerCase()
  const barTitle = cl?.[`${roleKey}BarTitle`] || ""
  const barDesc = cl?.[`${roleKey}BarDesc`] || ""
  const barPrimary = cl?.[`${roleKey}BarPrimary`] || ""
  const barSecondary = cl?.[`${roleKey}BarSecondary`] || ""
  const radialLabel = cl?.[`${roleKey}RadialLabel`] || ""
  const radialTrend = cl?.[`${roleKey}RadialTrend`] || ""
  const areaPrimary = cl?.[`${roleKey}AreaPrimary`] || ""
  const areaSecondary = cl?.[`${roleKey}AreaSecondary`] || ""
  const areaTrend = cl?.[`${roleKey}AreaTrend`] || ""

  const noMessage =
    (dictionary?.school?.dashboard?.readiness?.chartsEmpty as
      | string
      | undefined) || ""
  const areaTertiary = cl?.adminAreaTertiary || ""
  const hasSeats = real.attendance.some((d) => d.expected > 0)
  const hasJoins = real.joinsByDay.some(
    (d) => d.app + d.androidWeb + d.desktop > 0
  )
  const weekday = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, {
      weekday: "short",
      timeZone: "UTC",
    })
  return (
    <section className={className}>
      <SectionHeading title={sectionTitle} />
      <div className="space-y-4">
        {hasSeats ? (
          <InteractiveBarChart
            data={real.attendance.map((d) => ({
              date: d.date,
              primary: d.joined,
              secondary: d.expected,
            }))}
            title={barTitle}
            description={barDesc}
            primaryLabel={barPrimary}
            secondaryLabel={barSecondary}
            timeZone="UTC"
          />
        ) : (
          <ChartEmpty title={barTitle} message={noMessage} />
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {real.readinessPercent !== null ? (
            <RadialTextChart
              value={real.readinessPercent}
              suffix="%"
              label={radialLabel}
              trendLabel={radialTrend}
              maxValue={100}
              hideTrend
            />
          ) : (
            <ChartEmpty title={radialLabel} message={noMessage} />
          )}
          {hasJoins ? (
            <AreaChartStacked
              data={real.joinsByDay.map((d) => ({
                label: weekday(d.date),
                primary: d.app,
                secondary: d.androidWeb,
                tertiary: d.desktop,
              }))}
              primaryLabel={areaPrimary}
              secondaryLabel={areaSecondary}
              tertiaryLabel={areaTertiary}
              trendLabel={areaTrend}
              hideTrend
            />
          ) : (
            <ChartEmpty title={areaTrend} message={noMessage} />
          )}
        </div>
      </div>
    </section>
  )
}

export const ChartSection = React.memo(ChartSectionInner)
