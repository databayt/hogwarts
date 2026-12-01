// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Suspense } from "react"

import { Card, CardContent } from "@/components/ui/card"
import { currentUser } from "@/components/auth/auth"
import { CookieDebug } from "@/components/auth/cookie-debug"
import { TenantLoginRedirect } from "@/components/auth/tenant-login-redirect"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import type { School } from "@/components/school-marketing/types"

import { AccountantDashboard } from "./accountant"
import { AdminDashboard } from "./admin"
import { HomeBlock } from "./home-block"
import { MissedClassesStrip } from "./missed-classes-strip"
import { NextAction } from "./next-action"
import { ParentDashboard } from "./parent"
import { PhoneQuickActions } from "./phone-quick-actions"
import { PrincipalDashboard } from "./principal"
import {
  HomeBlockSkeleton,
  NextActionSkeleton,
  RoleDashboardSkeleton,
  TodayTimetableSkeleton,
} from "./skeletons"
import { StaffDashboard } from "./staff"
import { StudentDashboard } from "./student"
import { TeacherDashboard } from "./teacher"
import { TodayTimetable } from "./today-timetable"

// Extended user type that includes the properties added by our auth callbacks
type ExtendedUser = {
  id: string
  email?: string | null
  role?: string
  schoolId?: string | null
  name?: string
}

interface Props {
  school?: School // Make school prop optional
  dictionary?: Dictionary["school"] // Add dictionary prop
  locale?: string // Add locale prop
}

export default async function DashboardContent({
  school,
  dictionary,
  locale = "en",
}: Props = {}) {
  try {
    // Get current user with error handling
    let user: ExtendedUser | null = null
    try {
      user = (await currentUser()) as ExtendedUser | null
    } catch (error) {
      console.error("[DashboardContent] Error getting current user:", error)
      // Return login redirect on auth error
      return (
        <TenantLoginRedirect
          subdomain={school?.domain || "unknown"}
          className="mx-auto mt-20 max-w-md"
        />
      )
    }

    // If no user, show login component
    if (!user) {
      return (
        <TenantLoginRedirect
          subdomain={school?.domain || "unknown"}
          className="mx-auto mt-20 max-w-md"
        />
      )
    }

    // For now, use a default school name if not provided
    const schoolName =
      school?.name || dictionary?.dashboard?.yourSchool || "Your School"

    // Provide default translations if dictionary is not provided
    const dashboardDict = dictionary?.dashboard || {
      title: "Dashboard",
      welcome: "Welcome to balqalam",
    }

    const renderDashboard = () => {
      const userRole = user?.role || "USER"
      // Ensure we have a valid dictionary, use empty object as fallback
      const safeDict = dictionary || ({} as Dictionary["school"])

      switch (userRole) {
        case "STUDENT":
          return (
            <StudentDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "TEACHER":
          return (
            <TeacherDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "GUARDIAN":
          return (
            <ParentDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "STAFF":
          return (
            <StaffDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "ADMIN":
        case "DEVELOPER":
          // DEVELOPER (school-dashboard admin) sees AdminDashboard when viewing school subdomains
          return (
            <AdminDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "PRINCIPAL":
          return (
            <PrincipalDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        case "ACCOUNTANT":
          return (
            <AccountantDashboard
              user={user!}
              dictionary={safeDict}
              locale={locale}
            />
          )
        default:
          return <DefaultDashboard user={user!} dictionary={safeDict} />
      }
    }

    // The dashboard opens on the /live page's banner shape: the one thing to
    // do, as a full-width green card. Under it, from md up, one 8-column app
    // grid two tiles tall: the calendar widget across half of it (4x2), and
    // the home cluster plus four quick actions as 8 tiles in the other half
    // (both `contents` there, so their tiles
    // are this grid's items). On phones the same pieces stack in DOM order —
    // home block, card, today's classes, the quick-action row.
    //
    // Every async widget streams behind its own boundary, so the first paint
    // is the shell plus the quick actions (static) and each widget lands when
    // its own reads finish, not when the slowest one does. The fallbacks draw
    // the widget's box. Suspense adds no DOM, so the resolved tree is the one
    // the single boundary produced.
    const role = (user.role || "USER").toUpperCase()
    const hasToday = role === "STUDENT" || role === "TEACHER"

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-6 md:grid md:grid-cols-8 md:gap-x-8 md:gap-y-5">
          <Suspense fallback={<HomeBlockSkeleton />}>
            <HomeBlock locale={locale} />
          </Suspense>
          <Suspense
            fallback={
              <NextActionSkeleton className="md:col-span-full md:row-start-1 md:mb-3" />
            }
          >
            <NextAction
              locale={locale}
              className="md:col-span-full md:row-start-1 md:mb-3"
            />
          </Suspense>
          {role === "TEACHER" || role === "ADMIN" ? (
            <Suspense fallback={null}>
              <MissedClassesStrip locale={locale} />
            </Suspense>
          ) : null}
          <Suspense fallback={hasToday ? <TodayTimetableSkeleton /> : null}>
            <TodayTimetable locale={locale} dictionary={dictionary} />
          </Suspense>
          <PhoneQuickActions role={user.role || "USER"} locale={locale} />
        </div>
        <Suspense fallback={<RoleDashboardSkeleton role={user.role} />}>
          {renderDashboard()}
        </Suspense>
      </div>
    )
  } catch (error) {
    // Catch-all error handler for any unexpected errors
    console.error("[DashboardContent] Unexpected error:", error)
    const errorMessage = error instanceof Error ? error.message : String(error)

    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="p-6">
            <h3 className="mb-4">
              {dictionary?.dashboard?.roles?.errors?.loadTitle}
            </h3>
            <p className="text-muted-foreground mb-2">
              {dictionary?.dashboard?.roles?.errors?.loadBody}
            </p>
            <pre className="bg-muted max-h-40 overflow-auto rounded p-2 text-xs">
              {errorMessage}
            </pre>
            <CookieDebug />
          </CardContent>
        </Card>
      </div>
    )
  }
}

function DefaultDashboard({
  user,
  dictionary,
}: {
  user: ExtendedUser
  dictionary?: Dictionary["school"]
}) {
  return (
    <div className="grid gap-6">
      <div className="bg-card text-card-foreground rounded-lg border p-6 shadow-sm">
        <h3 className="mb-4">
          {dictionary?.dashboard?.dashboardComingSoon ||
            "Dashboard Coming Soon"}
        </h3>
        <p className="text-muted-foreground">
          {dictionary?.dashboard?.workingOnDashboard ||
            `We're working on a personalized dashboard for your role.`}{" "}
          ({user.role || dictionary?.dashboard?.unknown || "Unknown"})
        </p>
        <CookieDebug />
      </div>
    </div>
  )
}
