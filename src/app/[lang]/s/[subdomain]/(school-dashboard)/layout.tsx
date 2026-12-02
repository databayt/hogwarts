// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Suspense } from "react"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"

import { parseEnabledModules } from "@/lib/enabled-modules"
import { getSchoolBySubdomain } from "@/lib/subdomain-actions"
import { SidebarProvider } from "@/components/ui/sidebar"
import { ModalProvider } from "@/components/atom/modal/context"
import { SwitchAccountButton } from "@/components/auth/switch-account-button"
import { Chatbot } from "@/components/chatbot/chatbot"
import { supportRoleOf } from "@/components/chatbot/support"
import {
  isRTL as checkIsRTL,
  type Locale,
} from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { LocaleDictionaryProvider } from "@/components/internationalization/locale-dictionary-provider"
import { InstallCard } from "@/components/offline/install-card"
import { OldCopyBlocker } from "@/components/offline/old-copy-blocker"
import { OfflineSyncBanner } from "@/components/offline/sync-banner"
import { OfflineWarmup } from "@/components/offline/warmup"
import { ReportIssueFooter } from "@/components/report-issue-footer"
import { PageHeadingProvider } from "@/components/school-dashboard/context/page-heading-context"
import { PageHeadingDisplay } from "@/components/school-dashboard/context/page-heading-display"
import { SchoolProvider } from "@/components/school-dashboard/context/school-context"
import { AndroidAppGateMount } from "@/components/school-dashboard/live/android-app-gate-mount"
import { schoolAndroidApp } from "@/components/school-dashboard/live/android-app"
import { MustChangePasswordGate } from "@/components/school-dashboard/must-change-password-gate"
import { PodcastPlayerProvider } from "@/components/school-dashboard/podcast/player/provider"
import PlatformHeader from "@/components/template/platform-header/content"
import {
  platformNav,
  type Role as PlatformRole,
} from "@/components/template/platform-sidebar/config"
import PlatformSidebar from "@/components/template/platform-sidebar/content"
import { getText } from "@/components/translation/display"
import { detectLang } from "@/components/translation/util"

// All school-dashboard pages are dynamic - they require auth, subdomain lookup, and query the database
export const dynamic = "force-dynamic"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subdomain: string; lang: string }>
}): Promise<Metadata> {
  const { subdomain } = await params
  const result = await getSchoolBySubdomain(subdomain)
  if (result.success && result.data?.logoUrl) {
    return {
      icons: {
        icon: result.data.logoUrl,
        shortcut: result.data.logoUrl,
        apple: result.data.logoUrl,
      },
    }
  }
  return {}
}

interface PlatformLayoutProps {
  children: React.ReactNode
  params: Promise<{ subdomain: string; lang: string }>
}

/**
 * IMPORTANT: Auth checks use redirect() which throws a NEXT_REDIRECT error.
 * In Next.js 16 streaming SSR, pages can start rendering in parallel with
 * the layout. If the layout's redirect() fires after the page content has
 * already been streamed, the RSC payload contains both content AND a redirect
 * error, crashing the client with React Error #310 ("Rendered fewer hooks
 * than expected"). To prevent this, unauthenticated users are caught by
 * middleware (fast path), and the membership mismatch check returns an
 * inline access-denied UI instead of calling redirect().
 */
export default async function PlatformLayout({
  children,
  params,
}: Readonly<PlatformLayoutProps>) {
  const { subdomain, lang } = await params
  const [result, session, dictionary] = await Promise.all([
    getSchoolBySubdomain(subdomain),
    auth(),
    getDictionary(lang as Locale),
  ])

  if (!result.success) {
    if (result.errorType === "db_error") {
      throw new Error("Database temporarily unavailable")
    }
    notFound()
  }

  // A copy: result.data is the object held in getSchoolBySubdomain's
  // module-level cache, and the name is rewritten below per viewer language.
  // Mutating it in place served one visitor's translated name to every other
  // request for up to a minute — and sent each of them back through getText.
  const school = { ...result.data }

  // Translate school name for display when viewing in a different language
  if (lang === "en" && school.nameEn) {
    school.name = school.nameEn
  } else if (detectLang(school.name) !== lang && school.id) {
    school.name = await getText(
      school.name,
      detectLang(school.name) as "ar" | "en",
      lang as "ar" | "en",
      school.id
    )
  }

  // MEMBERSHIP GUARD — only school members and DEVELOPERs can access dashboard
  // Unauthenticated: redirect to login (middleware should catch this first,
  // but this is a safety net). redirect() is safe here because no children
  // content will stream for unauthenticated requests.
  if (!session?.user) {
    redirect(`/${lang}/login`)
  }

  // Membership mismatch: return inline access-denied UI instead of redirect()
  // to avoid the streaming RSC conflict described above.
  if (
    session.user.role !== "DEVELOPER" &&
    session.user.schoolId !== school.id
  ) {
    const isAr = lang === "ar"
    const denied = (dictionary as Record<string, any>)?.accessDenied
    return (
      <div
        dir={isAr ? "rtl" : "ltr"}
        style={{
          fontFamily:
            'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          height: "100vh",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <h1 style={{ fontSize: 24, fontWeight: 500, marginBottom: 16 }}>
          {isAr ? "تم رفض الوصول" : "Access Denied"}
        </h1>
        <p style={{ color: "#666", marginBottom: 24 }}>
          {isAr
            ? "ليس لديك صلاحية للوصول إلى لوحة تحكم هذه المدرسة."
            : "You don't have permission to access this school's dashboard."}
        </p>
        <p style={{ color: "#666", marginBottom: 24, maxWidth: 420 }}>
          {denied?.wrongAccount ??
            (isAr
              ? "دخلت بحساب ليس له مكان في هذه المدرسة. سجّل الدخول برقم الدخول الذي أعطته لك المدرسة."
              : "You are signed in with an account that has no place in this school. Sign in with the login code the school gave you.")}
        </p>
        <SwitchAccountButton lang={lang}>
          {denied?.signInOther ??
            (isAr ? "تسجيل الدخول بحساب آخر" : "Sign in with another account")}
        </SwitchAccountButton>
        <a
          href={`/${lang}`}
          style={{
            color: "#3b82f6",
            textDecoration: "underline",
            marginTop: 16,
            padding: "12px 8px",
          }}
        >
          {isAr ? "الذهاب إلى الصفحة الرئيسية" : "Go to homepage"}
        </a>
      </div>
    )
  }

  const serverRole = session.user.role
  const isRTL = checkIsRTL(lang as Locale)

  // The sidebar this role will see, as URLs, for the service worker to save
  // ahead of the first disconnection (same filter as the sidebar itself).
  const enabledModules = parseEnabledModules(school.enabledModules)
  const warmUrls = platformNav
    .filter((item) => item.roles.includes(serverRole as PlatformRole))
    .filter(
      (item) =>
        item.alwaysVisible ||
        !enabledModules ||
        enabledModules.includes(item.key)
    )
    .map((item) => `/${lang}${item.href}`)

  return (
    <LocaleDictionaryProvider lang={lang}>
      <SchoolProvider school={school}>
        <SidebarProvider>
          <ModalProvider>
            <PageHeadingProvider>
              {/* Ensure the provider's flex wrapper has a single column child to preserve layout */}
              {/* `has-[[data-immersive]]` — a page whose first block is a
                  full-bleed hero (the lumos lesson, drawing the same title
                  card the live room does) unpins the header for its whole
                  length: the artwork owns the top of the screen, and the bar
                  comes back the moment you scroll up. Every other dashboard
                  page keeps the sticky header, because nothing marks itself. */}
              <div
                className="flex min-h-svh w-full flex-col has-[[data-immersive]]:[&_[data-slot=platform-header]]:static"
                dir={isRTL ? "rtl" : "ltr"}
              >
                <PlatformHeader
                  school={school}
                  lang={lang}
                  serverRole={serverRole}
                />
                <div className="flex pt-6">
                  <PlatformSidebar
                    school={school}
                    lang={lang}
                    serverRole={serverRole}
                  />
                  <div className="dashboard-container overflow-x-clip px-2 pb-10 transition-[margin] duration-200 ease-in-out has-[[data-immersive]]:overflow-x-visible sm:px-0">
                    <PageHeadingDisplay />
                    <OfflineSyncBanner
                      labels={
                        (dictionary as Record<string, any>)?.lumos?.offline
                      }
                    />
                    <InstallCard
                      labels={
                        (dictionary as Record<string, any>)?.lumos?.offline
                      }
                      androidApk={schoolAndroidApp(subdomain, lang)}
                    />
                    <OldCopyBlocker
                      labels={
                        (dictionary as Record<string, any>)?.lumos?.offline
                      }
                      lang={lang}
                      app={schoolAndroidApp(subdomain, lang)}
                    />
                    <Suspense fallback={null}>
                      <AndroidAppGateMount subdomain={subdomain} lang={lang} />
                    </Suspense>
                    <OfflineWarmup urls={warmUrls} />
                    <PodcastPlayerProvider>{children}</PodcastPlayerProvider>
                    <ReportIssueFooter />
                  </div>
                </div>
                {/* The tech-support desk: answers how-to questions from the
                    help center, in the member's role, with the guide's
                    screenshots. Role and school are re-read from the session
                    on every message; the prop only picks the quick asks. */}
                <Chatbot
                  lang={lang as Locale}
                  promptType="schoolSupport"
                  supportRole={supportRoleOf(serverRole)}
                />
                {/* Admin-forced password reset. Streams in behind the page
                    instead of holding the whole layout for its lookup. */}
                <Suspense fallback={null}>
                  <MustChangePasswordGate
                    userId={session.user.id}
                    lang={lang}
                    sessionTv={session.user.tv}
                  />
                </Suspense>
                {/* The "Quick Guide" welcome dialog stood here, rendered for
                    every user who had not dismissed it. Phones stopped showing
                    it on 2026-09-13 (`4a16656dd`) and the desktop dashboard
                    now matches: the page opens on its own hero rather than
                    behind a modal. `welcome-dialog.tsx` and its
                    `dashboard.welcomeDialog` copy are untouched — restoring it
                    is re-adding this element and its import. */}
              </div>
            </PageHeadingProvider>
          </ModalProvider>
        </SidebarProvider>
      </SchoolProvider>
    </LocaleDictionaryProvider>
  )
}
