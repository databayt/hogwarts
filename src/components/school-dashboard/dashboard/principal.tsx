// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import Link from "next/link"
import { ChevronRight, TrendingDown, TrendingUp } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import type { Dictionary } from "@/components/internationalization/dictionaries"

import { getPrincipalDashboardData, getQuickLookData } from "./actions"
import { ActivityRings } from "./activity-rings"
import { EmptyState } from "./empty-state"
import {
  fill,
  fmtMoney,
  fmtNumber,
  fmtWeekday,
  fmtWeekdayFromIso,
} from "./format"
import { loadDashboardHero } from "./hero-data"
import { InvoiceHistorySection } from "./invoice-history-section"
import { PerformanceGauge, WeeklyActivityChart } from "./lazy-charts"
import { MetricCard } from "./metric-card"
import { ProgressCard } from "./progress-card"
import { QuickLookSection } from "./quick-look-section"
import { ResourceUsageSection } from "./resource-usage-section"
import { Upcoming, type PrincipalUpcomingData } from "./upcoming"
import { Weather } from "./weather"
import { getWeatherData } from "./weather-actions"

interface PrincipalDashboardProps {
  user: {
    id: string
    email?: string | null
    role?: string
    schoolId?: string | null
    name?: string
  }
  dictionary?: Dictionary["school"]
  locale?: string
}

export async function PrincipalDashboard({
  user,
  dictionary,
  locale = "en",
}: PrincipalDashboardProps) {
  const t = dictionary?.dashboard?.roles?.principal
  const errors = dictionary?.dashboard?.roles?.errors
  // Wrap entire component in try-catch for comprehensive error handling (like AdminDashboard)
  try {
    // Started before this dashboard's own data and awaited beside it —
    // see loadDashboardHero.
    const hero = loadDashboardHero(locale, { weather: false })
    // Fetch Quick Look and Weather data
    let quickLookData
    let weatherData
    try {
      const [qlData, weather] = await Promise.all([
        getQuickLookData(locale),
        getWeatherData("metric", locale),
      ])
      quickLookData = qlData
      weatherData = weather
    } catch (error) {
      console.error("[PrincipalDashboard] Error fetching data:", error)
    }

    const { school } = await hero
    const currency = school?.currency || "USD"

    // Fetch real data from database with error handling
    let totalStudents = 0
    let totalTeachers = 0
    let totalClasses = 0

    try {
      if (user.schoolId) {
        const { db } = await import("@/lib/db")
        const [students, teachers, classes] = await Promise.all([
          db.student.count({ where: { schoolId: user.schoolId } }),
          db.teacher.count({ where: { schoolId: user.schoolId } }),
          // "Classes" are sections (Grade 7-A) — subject-courses are retired
          db.section.count({ where: { schoolId: user.schoolId } }),
        ])
        totalStudents = students
        totalTeachers = teachers
        totalClasses = classes
      }
    } catch (error) {
      console.error("[PrincipalDashboard] Error fetching school data:", error)
    }

    // Fetch principal dashboard data from centralized server action
    let principalData
    try {
      principalData = await getPrincipalDashboardData()
    } catch (error) {
      console.error(
        "[PrincipalDashboard] Error fetching principal data:",
        error
      )
    }

    // Everything below comes from the school's own records. A score with no
    // records behind it is null and is not drawn; there are no defaults such
    // as "75" or "95".
    const {
      performanceScorecard = {
        overall: null,
        academic: null,
        attendance: null,
        financialHealth: null,
      },
      criticalAlerts = [],
      todaysPriorities = [],
      academicTrends = [],
      budgetStatus = null,
      weeklyAttendance = [],
    } = principalData || {}

    const weeklyAttendanceData = weeklyAttendance.map((d) => ({
      day: fmtWeekdayFromIso(d.date, locale),
      value: d.value,
    }))

    // Activity rings for school performance — only the scores that exist
    const performanceRings = [
      {
        label: t?.ringAcademic ?? "",
        value: performanceScorecard.academic,
        color: "#22c55e",
        unit: t?.unitScore ?? "",
      },
      {
        label: t?.ringAttendance ?? "",
        value: performanceScorecard.attendance,
        color: "#3b82f6",
        unit: t?.unitRate ?? "",
      },
    ].flatMap((r) =>
      r.value === null
        ? []
        : [{ ...r, value: r.value, current: r.value, target: 100 }]
    )

    const studentTeacherRatio =
      totalTeachers > 0 ? Math.round(totalStudents / totalTeachers) : null

    const pendingAnnouncements =
      todaysPriorities.find((p) => p.key === "pendingAnnouncements")?.count ?? 0

    const upcomingData: PrincipalUpcomingData = {
      criticalAlerts: criticalAlerts.map((a) => ({
        type: a.type,
        message: a.message,
        severity:
          a.severity === "high" || a.severity === "critical"
            ? "high"
            : a.severity === "medium"
              ? "medium"
              : "low",
      })),
      pendingApprovals: pendingAnnouncements,
    }

    const severityLabel = (severity: string) =>
      (t?.severity as Record<string, string> | undefined)?.[severity] ??
      severity

    const budgetStatusLabel = budgetStatus?.projections
      ? (t?.budgetStates as Record<string, string> | undefined)?.[
          budgetStatus.projections
        ]
      : undefined

    return (
      <div className="space-y-6">
        {/* ============ TOP HERO SECTION (Unified Order) ============ */}
        {/* Section 1: Upcoming + Weather */}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:gap-8">
          <Upcoming
            role="PRINCIPAL"
            data={upcomingData}
            locale={locale}
            subdomain={school?.domain || ""}
          />
          <Weather
            current={weatherData?.current}
            forecast={weatherData?.forecast}
            location={weatherData?.location}
          />
        </div>

        {/* Section 2: Quick Look (no title) */}
        <QuickLookSection
          locale={locale}
          subdomain={school?.domain || ""}
          data={quickLookData}
        />

        {/* Section 4: Resource Usage */}
        <ResourceUsageSection role="PRINCIPAL" />

        {/* Section 5: Invoice History (Budget Invoices) */}
        <InvoiceHistorySection role="PRINCIPAL" />

        {/* The School Analytics charts (`ChartSection role="PRINCIPAL"`) and the
            year-over-year grade line stood here with hand-written series
            (enrolment, attendance 92%, "+1.5%", Sep 78 / Oct 80 ...). They
            return when a query supplies the real series. */}

        {/* ============ PRINCIPAL-SPECIFIC SECTIONS ============ */}
        {/* Key Metrics Row */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard
            title={t?.totalStudents ?? ""}
            value={fmtNumber(totalStudents, locale)}
            iconName="Users"
            iconColor="text-blue-500"
            href={`/${locale}/students`}
          />
          <MetricCard
            title={t?.totalTeachers ?? ""}
            value={fmtNumber(totalTeachers, locale)}
            iconName="GraduationCap"
            iconColor="text-purple-500"
            href={`/${locale}/teachers`}
          />
          <MetricCard
            title={t?.activeClasses ?? ""}
            value={fmtNumber(totalClasses, locale)}
            iconName="BookOpen"
            iconColor="text-emerald-500"
            href={`/${locale}/subjects`}
          />
          {studentTeacherRatio !== null && (
            <MetricCard
              title={t?.studentTeacherRatio ?? ""}
              value={`${fmtNumber(studentTeacherRatio, locale)}:1`}
              iconName="BarChart3"
              iconColor="text-amber-500"
            />
          )}
        </div>

        {/* Critical Alerts */}
        {criticalAlerts.length > 0 && (
          <Card className="border-destructive/50 bg-destructive/5">
            <CardHeader className="pb-3">
              <CardTitle className="text-destructive flex items-center gap-2 text-base">
                {t?.criticalAlerts}
                <Badge variant="destructive">
                  {fmtNumber(criticalAlerts.length, locale)}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {criticalAlerts.map((alert, index) => (
                <div
                  key={index}
                  className="bg-background hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                >
                  <div>
                    <p className="font-medium">{alert.type}</p>
                    <p className="text-muted-foreground text-sm">
                      {alert.message}
                    </p>
                  </div>
                  <div className="text-end">
                    <Badge
                      variant={
                        alert.severity === "high" ? "destructive" : "secondary"
                      }
                    >
                      {severityLabel(alert.severity)}
                    </Badge>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {alert.action}
                    </p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Main Content Grid */}
        {(performanceRings.length > 0 ||
          performanceScorecard.overall !== null) && (
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Performance Rings */}
            {performanceRings.length > 0 && (
              <div className="lg:col-span-2">
                <ActivityRings
                  activities={performanceRings}
                  title={t?.schoolPerformance}
                />
              </div>
            )}

            {/* Overall Performance Gauge */}
            {performanceScorecard.overall !== null && (
              <PerformanceGauge
                value={Math.round(performanceScorecard.overall)}
                label={t?.schoolScore ?? ""}
                description={t?.schoolScoreDesc}
                maxValue={100}
                color="hsl(142, 76%, 36%)"
              />
            )}
          </div>
        )}

        {/* Weekly attendance — drawn only when attendance was taken */}
        {weeklyAttendanceData.length > 0 && (
          <WeeklyActivityChart
            data={weeklyAttendanceData}
            title={t?.weeklyAttendance}
            label={t?.weeklyAttendanceLabel}
            color="hsl(var(--chart-1))"
          />
        )}

        {/* Priorities and Academic Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Today's Priorities */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.todaysPriorities}</CardTitle>
              <Badge variant="outline">{fmtWeekday(new Date(), locale)}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {todaysPriorities.length > 0 ? (
                todaysPriorities.map((item, index) => (
                  <div
                    key={index}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <p className="font-medium">
                      {fill(
                        (t?.priorities as Record<string, string> | undefined)?.[
                          item.key
                        ],
                        { count: fmtNumber(item.count, locale) }
                      )}
                    </p>
                    <Badge variant="secondary">{t?.statusPending}</Badge>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="Calendar"
                  title={t?.noPriorities ?? ""}
                  description={t?.noPrioritiesDesc}
                />
              )}
            </CardContent>
          </Card>

          {/* Academic Trends */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">
                {t?.subjectPerformance}
              </CardTitle>
              <Link
                href={`/${locale}/grades`}
                className="text-primary flex items-center gap-1 text-sm hover:underline"
              >
                {t?.viewAll} <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {academicTrends.length > 0 ? (
                academicTrends.map((subject, index) => (
                  <div
                    key={index}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="font-medium">{subject.subject}</p>
                      <p className="text-muted-foreground text-sm">
                        {fill(t?.currentAverage, {
                          value: fmtNumber(Number(subject.currentAvg), locale, {
                            maximumFractionDigits: 1,
                          }),
                        })}
                      </p>
                    </div>
                    {/* The change badge only for a measured change; the
                        action reports "stable" until a previous period exists. */}
                    {subject.trend !== "stable" && (
                      <div className="flex items-center gap-2">
                        {subject.trend === "up" ? (
                          <TrendingUp className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <TrendingDown className="text-destructive h-4 w-4" />
                        )}
                        <Badge
                          variant={
                            subject.trend === "up" ? "default" : "destructive"
                          }
                          className={
                            subject.trend === "up"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                              : ""
                          }
                        >
                          {subject.improvement}
                        </Badge>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="BarChart3"
                  title={t?.noAcademicData ?? ""}
                  description={t?.noAcademicDataDesc}
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Budget Status — the school's approved budget, or an empty state */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t?.budgetStatus}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {budgetStatus &&
            budgetStatus.allocated !== null &&
            budgetStatus.remaining !== null &&
            budgetStatus.utilization !== null ? (
              <>
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">
                      {t?.allocated}
                    </span>
                    <span className="font-medium">
                      {fmtMoney(budgetStatus.allocated, locale, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t?.spent}</span>
                    <span className="font-medium text-amber-600 dark:text-amber-400">
                      {fmtMoney(budgetStatus.spent, locale, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">
                      {t?.remaining}
                    </span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      {fmtMoney(budgetStatus.remaining, locale, currency)}
                    </span>
                  </div>
                </div>
                <div className="border-t pt-2">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-muted-foreground text-sm">
                      {t?.utilization}
                    </span>
                    <span className="text-sm font-medium">
                      {fmtNumber(Math.round(budgetStatus.utilization), locale)}%
                    </span>
                  </div>
                  <Progress
                    value={Math.min(100, budgetStatus.utilization)}
                    className="h-2"
                  />
                  {budgetStatusLabel && (
                    <p className="text-muted-foreground mt-2 text-center text-xs">
                      {t?.status}: {budgetStatusLabel}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <EmptyState
                iconName="DollarSign"
                title={t?.noBudget ?? ""}
                description={t?.noBudgetDesc}
              />
            )}
          </CardContent>
        </Card>

        {/* The Discipline Summary, Staff Evaluations, Parent Satisfaction
            Survey, Strategic Goals and Board Meetings cards stood here. Their
            figures (a 5% incident rate, evaluations "due" in 5-day steps,
            satisfaction 91.3%, three meetings) were written into
            `actions.ts` for every school with no model behind them, so the
            cards were removed rather than shown. Each returns with the model
            that backs it. */}

        {/* Progress Cards */}
        {budgetStatus &&
          budgetStatus.allocated !== null &&
          budgetStatus.allocated > 0 && (
            <div className="grid gap-6 md:grid-cols-3">
              <ProgressCard
                title={t?.budgetUtilization ?? ""}
                current={budgetStatus.spent}
                total={budgetStatus.allocated}
                unit={t?.unitUtilized}
                iconName="DollarSign"
                showPercentage
              />
            </div>
          )}
      </div>
    )
  } catch (renderError) {
    // Catch any rendering errors and log them
    console.error("[PrincipalDashboard] Rendering error:", renderError)
    const errorMessage =
      renderError instanceof Error ? renderError.message : String(renderError)
    const errorStack =
      renderError instanceof Error ? renderError.stack : undefined
    console.error("[PrincipalDashboard] Error message:", errorMessage)
    console.error("[PrincipalDashboard] Error stack:", errorStack)
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="p-6">
            <h3 className="mb-4">{errors?.renderTitle}</h3>
            <p className="text-muted-foreground mb-2">{errors?.renderBody}</p>
            <pre className="bg-muted max-h-40 overflow-auto rounded p-2 text-xs">
              {errorMessage}
            </pre>
          </CardContent>
        </Card>
      </div>
    )
  }
}
