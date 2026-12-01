// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import Link from "next/link"
import { isToday, isTomorrow } from "date-fns"
import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { Dictionary } from "@/components/internationalization/dictionaries"

import { getFinancialSummary } from "./actions"
import { ActivityRings } from "./activity-rings"
import { EmptyState } from "./empty-state"
import {
  fill,
  fmtDay,
  fmtMoney,
  fmtMoneyCompact,
  fmtNumber,
  fmtTime,
} from "./format"
import { loadDashboardHero } from "./hero-data"
import { InvoiceHistorySection } from "./invoice-history-section"
import { PerformanceGauge } from "./lazy-charts"
import { MetricCard } from "./metric-card"
import { ProgressCard } from "./progress-card"
import { ResourceUsageSection } from "./resource-usage-section"

interface AccountantDashboardProps {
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

export async function AccountantDashboard({
  user,
  dictionary,
  locale = "en",
}: AccountantDashboardProps) {
  const t = dictionary?.dashboard?.roles?.accountant
  const errors = dictionary?.dashboard?.roles?.errors
  // Wrap entire component in try-catch for comprehensive error handling (like AdminDashboard)
  try {
    // Started before this dashboard's own data and awaited beside it —
    // see loadDashboardHero.
    const hero = loadDashboardHero(locale)
    // The Quick Look row is still hidden on this dashboard, so
    // `getQuickLookData` is not called here — restore it alongside the JSX
    // below. The Upcoming/Weather hero is back, so its fetch is made.

    const { school } = await hero
    const currency = school?.currency || "USD"
    const money = (n: number) => fmtMoney(n, locale, currency)
    const moneyCompact = (n: number) => fmtMoneyCompact(n, locale, currency)

    // Fetch real invoice data from database with error handling
    let totalInvoices = 0
    let paidInvoices = 0
    let unpaidInvoices = 0
    try {
      if (user.schoolId) {
        const { db } = await import("@/lib/db")
        const [total, paid, unpaid] = await Promise.all([
          db.userInvoice.count({ where: { schoolId: user.schoolId } }),
          db.userInvoice.count({
            where: { schoolId: user.schoolId, status: "PAID" },
          }),
          db.userInvoice.count({
            where: { schoolId: user.schoolId, status: "UNPAID" },
          }),
        ])
        totalInvoices = total
        paidInvoices = paid
        unpaidInvoices = unpaid
      }
    } catch (error) {
      console.error("[AccountantDashboard] Error fetching invoice data:", error)
    }

    // Fetch financial summary from centralized server action
    let financialData
    try {
      financialData = await getFinancialSummary()
    } catch (error) {
      console.error(
        "[AccountantDashboard] Error fetching financial summary:",
        error
      )
    }

    // Destructure with defaults for error handling
    const {
      revenue = { total: 0, pending: 0, overdue: 0, collectionRate: 0 },
      expenses = { total: 0, categories: [], budgetUtilization: 0 },
      budget = {
        allocated: 0,
        remaining: 0,
        utilizationRate: 0,
        status: "unknown",
      },
      recentTransactions = [],
      defaulters = [],
    } = financialData || {}

    // Map real data to display format with fallback
    const feeCollection = {
      totalFees: revenue.total + revenue.pending + revenue.overdue,
      collected: revenue.total,
      outstanding: revenue.pending,
      collectionRate: revenue.collectionRate,
      overdue: revenue.overdue,
    }

    // Map recent transactions from real data
    const todaysTransactions =
      recentTransactions.length > 0
        ? recentTransactions
            .slice(0, 4)
            .map(
              (tx: {
                id: string
                type: string
                amount: number
                date: Date
                studentName?: string
                description?: string
                status?: string
              }) => ({
                type: tx.type === "fee_payment" ? "payment" : "expense",
                amount: tx.amount,
                description: tx.studentName
                  ? fill(t?.feePaymentFor, { name: tx.studentName })
                  : tx.description || t?.transaction || "",
                status: tx.status === "completed" ? "completed" : "pending",
                time: fmtTime(tx.date, locale),
              })
            )
        : []

    // Map defaulters to pending payments format
    const pendingPaymentRows =
      defaulters.length > 0
        ? defaulters
            .slice(0, 4)
            .map(
              (d: {
                id: string
                name: string
                class: string
                outstandingAmount: number
                monthsOverdue: number
                lastPaymentDate: Date | null
              }) => ({
                student: d.name,
                grade: d.class,
                amount: d.outstandingAmount,
                dueDate:
                  d.lastPaymentDate ||
                  new Date(
                    Date.now() - d.monthsOverdue * 30 * 24 * 60 * 60 * 1000
                  ),
                status: d.monthsOverdue > 1 ? "overdue" : "due-soon",
              })
            )
        : []

    // Activity rings for financial health
    const outstandingShare =
      feeCollection.totalFees > 0
        ? (feeCollection.outstanding / feeCollection.totalFees) * 100
        : 0
    const financialRings = [
      {
        label: t?.ringCollection ?? "",
        value: feeCollection.collectionRate,
        color: "#22c55e",
        current: feeCollection.collected,
        target: feeCollection.totalFees,
        unit: t?.unitCollected ?? "",
      },
      {
        label: t?.ringInvoices ?? "",
        value: totalInvoices > 0 ? (paidInvoices / totalInvoices) * 100 : 0,
        color: "#3b82f6",
        current: paidInvoices,
        target: totalInvoices,
        unit: t?.unitPaid ?? "",
      },
      {
        label: t?.ringOutstanding ?? "",
        value: Math.max(0, 100 - outstandingShare),
        color: "#f59e0b",
        current: feeCollection.outstanding,
        target: 0,
        unit: t?.unitPending ?? "",
      },
    ]

    return (
      <div className="space-y-8">
        {/* ============ SHARED SECTIONS (the student dashboard's order) ======
            The page opens on the home block in `content.tsx` at every width —
            calendar widget, four tiles and the next-action card. The Quick Look
            row of announcements / events / notifications / messages stays
            hidden — restore it by putting its JSX back and re-importing
            `QuickLookSection` and `getQuickLookData`. */}
        <div className="space-y-6">
          {/* The Financial Analytics charts (`ChartSection role="ACCOUNTANT"`)
              are hidden: their revenue / expense series and "+8.5%" trend were
              hand-written placeholders. They return when a query supplies the
              real monthly series. */}
          <ResourceUsageSection role="ACCOUNTANT" />

          <InvoiceHistorySection role="ACCOUNTANT" />
        </div>

        {/* ============ ACCOUNTANT-SPECIFIC SECTIONS ============ */}
        {/* Key Metrics Row */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard
            title={t?.feesCollected ?? ""}
            value={moneyCompact(feeCollection.collected)}
            iconName="DollarSign"
            iconColor="text-emerald-500"
            href={`/${locale}/finance`}
          />
          <MetricCard
            title={t?.outstanding ?? ""}
            value={moneyCompact(feeCollection.outstanding)}
            iconName="Clock"
            iconColor="text-amber-500"
            href={`/${locale}/finance`}
          />
          <MetricCard
            title={t?.totalInvoices ?? ""}
            value={fmtNumber(totalInvoices, locale)}
            iconName="FileText"
            iconColor="text-blue-500"
            href={`/${locale}/finance/invoice`}
          />
          <MetricCard
            title={t?.overdue ?? ""}
            value={moneyCompact(feeCollection.overdue)}
            iconName="Bell"
            iconColor="text-destructive"
            href={`/${locale}/finance`}
          />
        </div>

        {/* The "Revenue vs Expenses" chart and the "Weekly Collections" chart
            stood here and were removed 2026-09-12: five of the six months and
            every one of the five days were written into this file by hand, and
            a made-up number on a finance dashboard is worse than no number.
            They come back when a query returns the real series — the charts
            themselves (`revenue-chart.tsx`, `weekly-chart.tsx`) are untouched.

            What is left of the two rows is real: the rings read the school's
            own collection rate and invoice counts, the gauge the same rate. */}
        <div className="grid gap-6 md:grid-cols-2">
          <ActivityRings
            activities={financialRings}
            title={t?.financialHealth}
          />

          <PerformanceGauge
            value={Math.round(feeCollection.collectionRate)}
            label={t?.collectionRate ?? ""}
            maxValue={100}
            color="hsl(142, 76%, 36%)"
          />
        </div>

        {/* Transactions and Payments Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Today's Transactions */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">
                {t?.recentTransactions}
              </CardTitle>
              <Badge variant="outline">{fmtDay(new Date(), locale)}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {todaysTransactions.length > 0 ? (
                todaysTransactions.map((transaction, index) => (
                  <div
                    key={index}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`rounded-full p-2 ${transaction.amount > 0 ? "bg-emerald-100 dark:bg-emerald-950" : "bg-red-100 dark:bg-red-950"}`}
                      >
                        {transaction.amount > 0 ? (
                          <ArrowDownRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <ArrowUpRight className="text-destructive h-4 w-4" />
                        )}
                      </div>
                      <div>
                        <p className="font-medium">{transaction.description}</p>
                        <p className="text-muted-foreground text-sm">
                          {transaction.time}
                        </p>
                      </div>
                    </div>
                    <div className="text-end">
                      <p
                        className={`font-bold ${
                          transaction.amount > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {transaction.amount > 0 ? "+" : ""}
                        {money(Math.abs(transaction.amount))}
                      </p>
                      <Badge
                        variant={
                          transaction.status === "completed"
                            ? "default"
                            : "secondary"
                        }
                        className={
                          transaction.status === "completed"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                            : ""
                        }
                      >
                        {transaction.status === "completed"
                          ? t?.statusCompleted
                          : t?.statusPending}
                      </Badge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="DollarSign"
                  title={t?.noTransactions ?? ""}
                  description={t?.noTransactionsDesc}
                />
              )}
            </CardContent>
          </Card>

          {/* Pending Payments */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.pendingPayments}</CardTitle>
              <Link
                href={`/${locale}/finance`}
                className="text-primary flex items-center gap-1 text-sm hover:underline"
              >
                {t?.viewAll} <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingPaymentRows.length > 0 ? (
                pendingPaymentRows.map((payment, index) => {
                  const dueDate = new Date(payment.dueDate)
                  const isOverdue = dueDate < new Date()
                  const isDueToday = isToday(dueDate)
                  const isDueTomorrow = isTomorrow(dueDate)

                  return (
                    <div
                      key={index}
                      className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                    >
                      <div>
                        <p className="font-medium">{payment.student}</p>
                        <p className="text-muted-foreground text-sm">
                          {payment.grade} • {t?.due}: {fmtDay(dueDate, locale)}
                        </p>
                      </div>
                      <div className="text-end">
                        <p className="font-bold">{money(payment.amount)}</p>
                        <Badge
                          variant={
                            isOverdue
                              ? "destructive"
                              : isDueToday || isDueTomorrow
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {isOverdue
                            ? t?.overdue
                            : isDueToday
                              ? t?.dueToday
                              : isDueTomorrow
                                ? t?.tomorrow
                                : fmtDay(dueDate, locale)}
                        </Badge>
                      </div>
                    </div>
                  )
                })
              ) : (
                <EmptyState
                  iconName="FileText"
                  title={t?.noPendingPayments ?? ""}
                  description={t?.noPendingPaymentsDesc}
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* A "Financial Calendar" card stood here and was removed
            2026-09-12: its four deadlines — monthly report, audit prep, tax
            filing, budget review — were written into this file at fixed
            offsets from today, for every school. No model backs them yet. */}

        {/* Summary Stats */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t?.financialSummary}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-6 md:grid-cols-4">
              <div className="bg-muted/30 rounded-lg p-4 text-center">
                <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                  {moneyCompact(feeCollection.collected)}
                </p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t?.totalCollected}
                </p>
              </div>
              <div className="bg-muted/30 rounded-lg p-4 text-center">
                <p className="text-3xl font-bold text-amber-600 dark:text-amber-400">
                  {moneyCompact(feeCollection.outstanding)}
                </p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t?.outstanding}
                </p>
              </div>
              <div className="bg-muted/30 rounded-lg p-4 text-center">
                <p className="text-3xl font-bold text-blue-600 dark:text-blue-400">
                  {fmtNumber(totalInvoices, locale)}
                </p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t?.invoices}
                </p>
              </div>
              <div className="bg-muted/30 rounded-lg p-4 text-center">
                <p className="text-primary text-3xl font-bold">
                  {fmtNumber(Math.round(feeCollection.collectionRate), locale)}%
                </p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t?.collectionRate}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Progress Cards */}
        <div className="grid gap-6 md:grid-cols-2">
          <ProgressCard
            title={t?.feeCollection ?? ""}
            current={feeCollection.collected}
            total={feeCollection.totalFees}
            unit={t?.unitCollected}
            iconName="DollarSign"
            showPercentage
          />
          <ProgressCard
            title={t?.invoicesPaid ?? ""}
            current={paidInvoices}
            total={Math.max(totalInvoices, 1)}
            unit={t?.unitInvoices}
            iconName="FileText"
            showPercentage
          />
        </div>
      </div>
    )
  } catch (renderError) {
    // Catch any rendering errors and log them
    console.error("[AccountantDashboard] Rendering error:", renderError)
    const errorMessage =
      renderError instanceof Error ? renderError.message : String(renderError)
    const errorStack =
      renderError instanceof Error ? renderError.stack : undefined
    console.error("[AccountantDashboard] Error message:", errorMessage)
    console.error("[AccountantDashboard] Error stack:", errorStack)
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
