// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import Link from "next/link"
import { ChevronRight } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { Dictionary } from "@/components/internationalization/dictionaries"

import { getStaffDashboardData } from "./actions"
import { EmptyState } from "./empty-state"
import { fill, fmtNumber, fmtWeekday } from "./format"
import { loadDashboardHero } from "./hero-data"
import { InvoiceHistorySection } from "./invoice-history-section"
import { MetricCard } from "./metric-card"
import { ResourceUsageSection } from "./resource-usage-section"

interface StaffDashboardProps {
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

export async function StaffDashboard({
  user,
  dictionary,
  locale = "en",
}: StaffDashboardProps) {
  const t = dictionary?.dashboard?.roles?.staff
  const errors = dictionary?.dashboard?.roles?.errors
  const labels = (key: "priorities" | "statuses") =>
    (t?.[key] as Record<string, string> | undefined) ?? {}
  const priorityLabel = (p: string) => labels("priorities")[p] ?? p
  const statusLabel = (s: string) => labels("statuses")[s] ?? s

  // Wrap entire component in try-catch for comprehensive error handling (like AdminDashboard)
  try {
    // Started before this dashboard's own data and awaited beside it —
    // see loadDashboardHero.
    const hero = loadDashboardHero(locale)
    // The Quick Look row is still hidden on this dashboard, so
    // `getQuickLookData` is not called here — restore it alongside the JSX
    // below. The Upcoming/Weather hero is back, so its fetch is made.

    await hero

    // Fetch staff dashboard data from centralized server action
    let staffData
    try {
      staffData = await getStaffDashboardData()
    } catch (error) {
      console.error("[StaffDashboard] Error fetching staff data:", error)
    }

    // Destructure with defaults for error handling
    const {
      tasks: todayTasks = [],
      requests: pendingRequests = [],
      approvals: pendingApprovals = [],
      maintenance: maintenanceRequests = [],
      inventory: inventoryAlerts = [],
      visitors: visitorLog = [],
    } = staffData || {}

    const urgentRequests = pendingRequests.filter(
      (r) => r.urgency === "high"
    ).length
    const urgentMaintenance = maintenanceRequests.filter(
      (m) => m.priority === "high"
    ).length
    const onSite = visitorLog.filter((v) => v.status === "checked-in").length

    return (
      <div className="space-y-8">
        {/* ============ SHARED SECTIONS (the student dashboard's order) ======
            The page opens on the home block in `content.tsx` at every width —
            calendar widget, four tiles and the next-action card. The Quick Look
            row of announcements / events / notifications / messages stays
            hidden — restore it by putting its JSX back and re-importing
            `QuickLookSection` and `getQuickLookData`. */}
        <div className="space-y-6">
          {/* The Work Analytics charts (`ChartSection role="STAFF"`) are
              hidden: their task and request series were hand-written
              placeholders. The same went for the productivity rings, the
              weekly completion chart, the efficiency gauge, the workflow
              summary and the progress cards below — each read a task total
              that was written into `actions.ts` (a `+ 19` buffer, eight
              "in queue"), the same for every school. They return when a task
              model supplies real counts. */}
          <ResourceUsageSection role="STAFF" />

          <InvoiceHistorySection role="STAFF" />
        </div>

        {/* ============ STAFF-SPECIFIC SECTIONS ============ */}
        {/* Key Metrics Row */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard
            title={t?.todaysTasks ?? ""}
            value={fmtNumber(todayTasks.length, locale)}
            iconName="ClipboardList"
            iconColor="text-blue-500"
            href={`/${locale}/school`}
          />
          <MetricCard
            title={t?.pendingRequests ?? ""}
            value={fmtNumber(pendingRequests.length, locale)}
            iconName="FileText"
            iconColor={
              urgentRequests > 2 ? "text-destructive" : "text-amber-500"
            }
            href={`/${locale}/school`}
          />
          <MetricCard
            title={t?.visitorsToday ?? ""}
            value={fmtNumber(onSite, locale)}
            iconName="Users"
            iconColor="text-purple-500"
          />
          <MetricCard
            title={t?.alerts ?? ""}
            value={fmtNumber(
              inventoryAlerts.length + urgentMaintenance,
              locale
            )}
            iconName="Bell"
            iconColor="text-amber-500"
          />
        </div>

        {/* Today's Tasks */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">{t?.todaysTasks}</CardTitle>
            <Badge variant="outline">{fmtWeekday(new Date(), locale)}</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            {todayTasks.length > 0 ? (
              todayTasks.map((task) => (
                <div
                  key={task.id}
                  className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-medium ${task.status === "completed" ? "text-muted-foreground line-through" : ""}`}
                    >
                      {task.task}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {t?.due}: {task.dueTime}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        task.priority === "high"
                          ? "destructive"
                          : task.priority === "medium"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {priorityLabel(task.priority)}
                    </Badge>
                    <Badge
                      variant={
                        task.status === "completed"
                          ? "default"
                          : task.status === "in-progress"
                            ? "secondary"
                            : "outline"
                      }
                      className={
                        task.status === "completed"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                          : ""
                      }
                    >
                      {statusLabel(task.status)}
                    </Badge>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState
                iconName="ClipboardList"
                title={t?.noTasks ?? ""}
                description={t?.noTasksDesc}
              />
            )}
          </CardContent>
        </Card>

        {/* Requests and Approvals Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Pending Requests */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.pendingRequests}</CardTitle>
              <Badge variant={urgentRequests > 0 ? "destructive" : "secondary"}>
                {fill(t?.urgentCount, {
                  count: fmtNumber(urgentRequests, locale),
                })}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingRequests.length > 0 ? (
                pendingRequests.slice(0, 4).map((request) => (
                  <div
                    key={request.id}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="font-medium">{request.type}</p>
                      <p className="text-muted-foreground text-sm">
                        {request.requester} • {request.department}
                      </p>
                    </div>
                    <div className="text-end">
                      <Badge
                        variant={
                          request.urgency === "high"
                            ? "destructive"
                            : request.urgency === "medium"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {priorityLabel(request.urgency)}
                      </Badge>
                      <p className="text-muted-foreground mt-1 text-xs">
                        {fill(t?.daysOpen, {
                          count: fmtNumber(request.daysOpen, locale),
                        })}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="FileText"
                  title={t?.noRequests ?? ""}
                  description={t?.noRequestsDesc}
                />
              )}
            </CardContent>
          </Card>

          {/* Pending Approvals */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.pendingApprovals}</CardTitle>
              <Link
                href={`/${locale}/school`}
                className="text-primary flex items-center gap-1 text-sm hover:underline"
              >
                {t?.viewAll} <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingApprovals.length > 0 ? (
                pendingApprovals.map((approval) => (
                  <div
                    key={approval.id}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="font-medium">{approval.item}</p>
                      <p className="text-muted-foreground text-sm">
                        {approval.requester}
                      </p>
                    </div>
                    <div className="text-end">
                      <Badge
                        variant={
                          approval.daysLeft <= 2
                            ? "destructive"
                            : approval.daysLeft <= 5
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {fill(t?.daysLeft, {
                          count: fmtNumber(approval.daysLeft, locale),
                        })}
                      </Badge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="CheckCircle"
                  title={t?.noApprovals ?? ""}
                  description={t?.noApprovalsDesc}
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Operations Grid */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {/* Maintenance Requests */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.maintenance}</CardTitle>
              <Badge
                variant={urgentMaintenance > 0 ? "destructive" : "secondary"}
              >
                {fill(t?.urgentCount, {
                  count: fmtNumber(urgentMaintenance, locale),
                })}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {maintenanceRequests.length > 0 ? (
                maintenanceRequests.map((request) => (
                  <div
                    key={request.id}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{request.issue}</p>
                      <p className="text-muted-foreground text-sm">
                        {request.assignedTo}
                      </p>
                    </div>
                    <Badge
                      variant={
                        request.priority === "high"
                          ? "destructive"
                          : request.status === "in-progress"
                            ? "default"
                            : "secondary"
                      }
                    >
                      {statusLabel(request.status)}
                    </Badge>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="Settings"
                  title={t?.noMaintenance ?? ""}
                  description={t?.noMaintenanceDesc}
                />
              )}
            </CardContent>
          </Card>

          {/* Inventory Alerts */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.inventoryAlerts}</CardTitle>
              <Badge
                variant={
                  inventoryAlerts.filter((i) => i.quantity === 0).length > 0
                    ? "destructive"
                    : "secondary"
                }
              >
                {fill(t?.alertsCount, {
                  count: fmtNumber(inventoryAlerts.length, locale),
                })}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {inventoryAlerts.length > 0 ? (
                inventoryAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="font-medium">{alert.item}</p>
                      <p className="text-muted-foreground text-sm">
                        {fill(t?.inStock, {
                          quantity: fmtNumber(alert.quantity, locale),
                          threshold: fmtNumber(alert.threshold, locale),
                        })}
                      </p>
                    </div>
                    <Badge
                      variant={
                        alert.quantity === 0 ? "destructive" : "secondary"
                      }
                    >
                      {alert.quantity === 0 ? t?.outOfStock : t?.lowStock}
                    </Badge>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="FolderOpen"
                  title={t?.noInventory ?? ""}
                  description={t?.noInventoryDesc}
                />
              )}
            </CardContent>
          </Card>

          {/* Today's Visitors */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{t?.visitorLog}</CardTitle>
              <Badge variant="outline">
                {fill(t?.onSite, { count: fmtNumber(onSite, locale) })}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {visitorLog.length > 0 ? (
                visitorLog.map((visitor) => (
                  <div
                    key={visitor.id}
                    className="hover:bg-muted/50 flex items-center justify-between rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="font-medium">{visitor.visitor}</p>
                      <p className="text-muted-foreground text-sm">
                        {visitor.purpose}
                      </p>
                    </div>
                    <div className="text-end">
                      <Badge
                        variant={
                          visitor.status === "checked-in"
                            ? "default"
                            : "secondary"
                        }
                      >
                        {statusLabel(visitor.status)}
                      </Badge>
                      <p className="text-muted-foreground mt-1 text-xs">
                        {visitor.time}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  iconName="Users"
                  title={t?.noVisitors ?? ""}
                  description={t?.noVisitorsDesc}
                />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    )
  } catch (renderError) {
    // Catch any rendering errors and log them
    console.error("[StaffDashboard] Rendering error:", renderError)
    const errorMessage =
      renderError instanceof Error ? renderError.message : String(renderError)
    const errorStack =
      renderError instanceof Error ? renderError.stack : undefined
    console.error("[StaffDashboard] Error message:", errorMessage)
    console.error("[StaffDashboard] Error stack:", errorStack)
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
