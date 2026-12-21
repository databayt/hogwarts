// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest, NextResponse } from "next/server"
import {
  isRouteAllowedForRole,
  isSaasDashboardRoute,
  type Role,
} from "@/routes"
import { decode } from "next-auth/jwt"

import { resolveCustomDomain } from "@/lib/custom-domain"
import {
  FIRST_TOUCH_COOKIE,
  FIRST_TOUCH_DAYS,
  firstTouchFromParams,
  parseFirstTouch,
  serializeFirstTouch,
} from "@/lib/doors/pure"
import {
  isAppVersionRefused,
  parseMinVersion,
  updateRequiredBody,
} from "@/lib/mobile-app-version"
import {
  cookieDomainForHost,
  getSubdomainFromHost,
  isMainDomainHost,
} from "@/lib/root-domain"
import { isTenantOnlyPath } from "@/lib/tenant-paths"
import { currentSubjectSlug } from "@/components/catalog/legacy-slugs"
import { i18n, type Locale } from "@/components/internationalization/config"
import {
  detectLocale,
  pathnameHasLocale,
} from "@/components/internationalization/locale-detect"

/**
 * Edge Function Middleware - Multi-Tenant URL Rewriting
 *
 * CRITICAL: This runs on EVERY request. Must stay <1MB (Edge Function limit).
 * Uses lightweight patterns instead of importing NextAuth (too heavy).
 *
 * REQUEST FLOW:
 * 1. Skip static files and API auth routes (fast path)
 * 2. Detect locale from cookie or Accept-Language header
 * 3. Detect subdomain from host:
 *    - Production: school.databayt.org → "school"
 *    - Preview: tenant---branch.vercel.app → "tenant"
 *    - Development: subdomain.localhost:3000 → "subdomain"
 * 4. Auth check via session cookie (not NextAuth - too heavy)
 * 5. Role-based route protection via JWT decode (no crypto verification)
 * 6. URL rewrite: /dashboard → /[lang]/s/[subdomain]/dashboard
 *
 * GOTCHAS:
 * - Auth routes (/login, /join) are NOT rewritten - they exist globally
 * - ed.databayt.org is the main domain, NOT a subdomain
 * - JWT decode is lightweight; full verification in server actions
 * - x-subdomain header passed to downstream components
 *
 * See: src/lib/tenant-context.ts for how x-subdomain is consumed
 */

// Inlined route arrays to avoid imports
// NOTE: /onboarding removed from public routes - requires authentication
// This ensures server-side redirect to login instead of unreliable client-side check
const publicRoutes = [
  "/",
  "/new-verification",
  "/features",
  "/pricing",
  "/brochure",
  "/community",
  "/wa-preview",
  // The offline library: served by the service worker when navigation fails,
  // so it must be reachable (and precacheable) without a session. It holds
  // no server data — everything it shows lives in the device's IndexedDB.
  "/offline",
  // The homepage's own footer and FAQ both link to "الترخيص" — the font
  // licence — so these have to stay reachable without an account, the way
  // they are on the page this homepage mirrors. Mirrors publicRoutes in
  // src/routes.ts.
  "/licenses",
  "/licenses-en",
  // Public marketing survey (lead-gen) — anyone can answer it.
  "/survey",
  // Play-listing legal pages: public, no account.
  "/privacy",
  "/delete-account",
]
const authRoutes = ["/login", "/join", "/error", "/reset", "/new-password"]

// Public school-marketing routes (school subdomain public pages - no auth required)
// NOTE: /application removed - requires auth to couple application to userId
// NOTE: /application/status is public because it uses OTP verification, not session auth
const publicSiteRoutes = [
  "/about",
  "/academic",
  "/admissions",
  "/tour",
  "/inquiry",
  "/application/status",
]

// Public token-share pages: /{route}/{unguessable-token}. The token IS the
// credential (crypto-random, globally unique, revocable), so these must be
// reachable with no session — a parent opens an invoice or report card from a
// WhatsApp link without an account. They live at the app root
// (src/app/[lang]/<route>/[token]) and are served globally like auth routes:
// never subdomain-rewritten, never bounced to login.
const publicShareRoutes = ["/invoice/", "/report-card/", "/certificate/"]

// Root-level pages that live at src/app/[lang]/<route> and have no twin inside
// the tenant tree. Like the auth routes they must be served as-is on a school
// host, never rewritten under /s/<subdomain>/ — the invitation email now links
// to the school's own domain, and the rewrite made that link a 404. They are
// NOT public: an invitee still gets bounced to login first (with the school's
// context), which is the intended flow.
const globalRootRoutes = ["/accept-invite", "/privacy", "/delete-account"]

function isPublicShareRoute(pathWithoutLocale: string): boolean {
  return publicShareRoutes.some(
    (route) =>
      pathWithoutLocale.startsWith(route) &&
      pathWithoutLocale.length > route.length
  )
}

// Lightweight locale detection — pure logic lives in locale-detect.ts so
// the precedence rules are unit-tested against the code that actually runs.
function getLocale(request: NextRequest): Locale {
  return detectLocale({
    cookieLocale: request.cookies.get("NEXT_LOCALE")?.value,
    acceptLanguage: request.headers.get("accept-language"),
  })
}

const SESSION_COOKIE = "authjs.session-token"
const ROLE_COOKIE = "authjs.role"

type SessionState = "none" | "valid" | "stale"

/**
 * The locale cookie used to be written on EVERY response. Cookies set by the
 * proxy are merged into the request store's mutable cookies, and a Server
 * Action whose request store shows a modified cookie is answered with a full
 * re-render of the page (`x-action-revalidated`) — 1.1 MB per action on the
 * dashboard, twice on mount, plus a purge of the router cache that re-fired
 * every prefetch. Write the cookie only when it actually changes.
 */
function setLocaleCookie(
  response: NextResponse,
  req: NextRequest,
  locale: Locale
): void {
  if (req.cookies.get("NEXT_LOCALE")?.value === locale) return
  response.cookies.set("NEXT_LOCALE", locale, {
    maxAge: 31536000,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  })
}

/**
 * Verify the session cookie instead of trusting its presence.
 *
 * A cookie signed with a previous AUTH_SECRET (rotated 2026-09-12) decodes to
 * nothing. Treating it as "authenticated" sent /login to /dashboard, whose
 * layout found no session and sent it back — a redirect loop that locked out
 * every user who was signed in before the rotation. "stale" tells the caller
 * to clear the cookie on the response so the next request starts clean.
 */
async function getSessionState(
  request: NextRequest
): Promise<{ state: SessionState; userId: string | null }> {
  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (!token) return { state: "none", userId: null }
  const secret = process.env.AUTH_SECRET
  // Cannot verify here; layouts still call auth().
  if (!secret) return { state: "valid", userId: null }
  try {
    const payload = await decode({ token, secret, salt: SESSION_COOKIE })
    if (!payload) return { state: "stale", userId: null }
    const id = (payload as { id?: unknown; sub?: unknown }).id ?? payload.sub
    return { state: "valid", userId: typeof id === "string" ? id : null }
  } catch {
    return { state: "stale", userId: null }
  }
}

/**
 * A short, non-reversible key for the signed-in user, sent as
 * `x-session-key` on every response. The service worker namespaces its
 * page cache by it: a different key (another account on the same device)
 * or no key (signed out) drops the previous person's saved pages, so an
 * offline replay can only ever show the user their own screens. The key is
 * a truncated SHA-256 of the user id and AUTH_SECRET — it identifies a
 * session to the worker and nothing else.
 */
const sessionKeyCache = new Map<string, string>()

async function sessionKeyFor(userId: string): Promise<string | null> {
  const secret = process.env.AUTH_SECRET
  if (!secret) return null
  const cached = sessionKeyCache.get(userId)
  if (cached) return cached
  const bytes = new TextEncoder().encode(`${userId}:${secret}`)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  const key = Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("")
  if (sessionKeyCache.size > 5000) sessionKeyCache.clear()
  sessionKeyCache.set(userId, key)
  return key
}

/**
 * First-touch attribution (hogwarts#660): the first visit that carries a door
 * (`?door=`) or social utm tags leaves a 30-day first-party cookie with the
 * door and the utm tags, nothing else. Set on pages only (GET), and only when
 * no valid cookie exists, so a later visit never overwrites the first, and a
 * Server Action POST never sees a changed cookie (see setLocaleCookie).
 */
function setFirstTouch(response: NextResponse, req: NextRequest): void {
  if (req.method !== "GET") return
  if (req.nextUrl.pathname.startsWith("/wa/")) return // the route sets its own
  const touch = firstTouchFromParams(req.nextUrl.searchParams)
  if (!touch) return
  if (parseFirstTouch(req.cookies.get(FIRST_TOUCH_COOKIE)?.value)) return
  response.cookies.set(FIRST_TOUCH_COOKIE, serializeFirstTouch(touch), {
    maxAge: FIRST_TOUCH_DAYS * 86400,
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    domain: cookieDomainForHost(req.headers.get("host") || ""),
  })
}

/** Expire the session + role cookies with the same attributes auth.ts set them with. */
function clearStaleSession(response: NextResponse, host: string): NextResponse {
  const domain = cookieDomainForHost(host)
  for (const name of [SESSION_COOKIE, ROLE_COOKIE]) {
    response.cookies.set(name, "", {
      path: "/",
      domain,
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    })
  }
  return response
}

/**
 * Extract user role from the lightweight role cookie set by auth.ts session callback.
 * The session cookie is JWE-encrypted (5-part token) and cannot be decoded in Edge
 * without importing jose. Instead, auth.ts syncs a plain-text `authjs.role` cookie
 * that mirrors the session role. Full verification still happens via auth() in layouts.
 */
function getRoleFromCookie(request: NextRequest): Role | null {
  const role = request.cookies.get("authjs.role")?.value
  if (!role) return null
  return role as Role
}

export async function proxy(req: NextRequest) {
  // The one choke point for refusing old Android builds: every /api/mobile/*
  // call passes here (see the matcher), so no route repeats the check.
  if (req.nextUrl.pathname.startsWith("/api/mobile/")) {
    const min = parseMinVersion(process.env.MOBILE_MIN_APP_VERSION)
    if (
      isAppVersionRefused({
        pathname: req.nextUrl.pathname,
        header: req.headers.get("x-app-version"),
        min,
      })
    ) {
      return NextResponse.json(
        updateRequiredBody(min, req.headers.get("accept-language")),
        { status: 426 }
      )
    }
    return NextResponse.next()
  }
  const session = await getSessionState(req)
  const response = await routeRequest(req, session.state === "valid")
  setFirstTouch(response, req)
  if (session.state === "stale") {
    return clearStaleSession(response, req.headers.get("host") || "")
  }
  if (session.state === "valid" && session.userId) {
    const key = await sessionKeyFor(session.userId)
    if (key) response.headers.set("x-session-key", key)
  }
  return response
}

async function routeRequest(req: NextRequest, authenticated: boolean) {
  const url = req.nextUrl.clone()
  const host = req.headers.get("host") || ""

  // /wa/<door> (hogwarts#660): the tagged WhatsApp link. Public, no locale
  // prefix, no login, no tenant rewrite: the route counts the click and
  // redirects to wa.me on every host.
  if (url.pathname === "/wa" || url.pathname.startsWith("/wa/")) {
    return NextResponse.next()
  }

  // Skip static files and ALL API routes (API routes don't need subdomain rewriting)
  // API routes handle their own auth and tenant context
  if (
    url.pathname.startsWith("/_next") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.match(/\.(png|jpg|jpeg|gif|ico|svg|css|js|woff2?)$/)
  ) {
    return NextResponse.next()
  }

  // Subjects renamed to their catalog ids keep their old URLs alive.
  const segments = url.pathname.split("/")
  const renamed = segments.map((seg) => currentSubjectSlug(seg) ?? seg)
  if (renamed.some((seg, i) => seg !== segments[i])) {
    url.pathname = renamed.join("/")
    return NextResponse.redirect(url, 308)
  }

  // Check if pathname has locale
  const hasLocale = pathnameHasLocale(url.pathname)

  // Get current locale
  let locale: Locale
  if (hasLocale) {
    locale = url.pathname.split("/")[1] as Locale
  } else {
    locale = getLocale(req)
  }

  // Get pathname without locale
  const pathWithoutLocale = hasLocale
    ? url.pathname.replace(`/${locale}`, "") || "/"
    : url.pathname

  // Detect subdomain early - needed for auth redirects and URL rewriting
  // CRITICAL: marketing hosts (ed.databayt.org, balqalam.com, www.*) are NOT
  // tenants. Host → tenant parsing for every root domain (databayt.org,
  // balqalam.com), Vercel previews and *.localhost lives in
  // src/lib/root-domain.ts — shared with auth so both stay in lockstep.
  let subdomain: string | null = getSubdomainFromHost(host)

  // Custom domain detection (e.g., school.edu.sa → resolve to subdomain via Redis)
  // Only check if no subdomain was found via standard patterns. Marketing
  // hosts are excluded so our own root domains can never be remapped to a
  // tenant through a Redis entry.
  if (!subdomain && !isMainDomainHost(host)) {
    const customSubdomain = await resolveCustomDomain(host)
    if (customSubdomain) {
      subdomain = customSubdomain
    }
  }

  // Check route type
  const isPublic =
    publicRoutes.includes(pathWithoutLocale) ||
    pathWithoutLocale.startsWith("/docs") ||
    pathWithoutLocale.startsWith("/features") ||
    pathWithoutLocale.startsWith("/lumos") ||
    pathWithoutLocale.startsWith("/community") ||
    pathWithoutLocale.startsWith("/wa-preview") ||
    isPublicShareRoute(pathWithoutLocale)

  // Check if it's a public school-marketing route (for subdomains)
  // Handle both clean URLs (/application) and internal paths (/s/{subdomain}/application)
  const pathForRouteCheck = pathWithoutLocale.startsWith(`/s/${subdomain}/`)
    ? pathWithoutLocale.replace(`/s/${subdomain}`, "")
    : pathWithoutLocale

  // Legacy clean-URL alias: /apply → /application (the auth-gated admission entry).
  // The public /apply rewrite was dropped when application became auth-coupled
  // (see publicSiteRoutes note above); redirect old links/bookmarks to the live
  // route, which itself sends unauthenticated visitors to login. Redirect early —
  // before the auth checks — so callbackUrl carries /application, not the dead /apply.
  if (
    subdomain &&
    (pathForRouteCheck === "/apply" || pathForRouteCheck.startsWith("/apply/"))
  ) {
    const rest = pathForRouteCheck.slice("/apply".length)
    const applyRedirect = new URL(`/${locale}/application${rest}`, req.url)
    applyRedirect.search = url.search
    return NextResponse.redirect(applyRedirect)
  }

  const isPublicSiteRoute =
    subdomain &&
    (pathWithoutLocale === "/" ||
      pathWithoutLocale === `/s/${subdomain}` ||
      publicSiteRoutes.some(
        (route) =>
          pathForRouteCheck === route ||
          pathForRouteCheck.startsWith(`${route}/`)
      ))

  const isAuth = authRoutes.includes(pathWithoutLocale)

  // Redirect logged-in users away from auth pages
  if (isAuth && authenticated) {
    // Honor callbackUrl if present (e.g., login → onboarding flow)
    const authCallbackUrl = url.searchParams.get("callbackUrl")
    if (authCallbackUrl && authCallbackUrl.startsWith("/")) {
      return NextResponse.redirect(new URL(authCallbackUrl, req.url))
    }

    let redirectPath: string
    if (subdomain) {
      // School subdomain: redirect to school dashboard (clean URL, middleware will rewrite)
      redirectPath = `/${locale}/dashboard`
    } else {
      // Main domain: check role
      const role = getRoleFromCookie(req)
      if (role === "DEVELOPER") {
        // DEVELOPER → SaaS dashboard
        redirectPath = `/${locale}/dashboard`
      } else {
        // Non-DEVELOPER → stay on homepage (NOT dashboard, NOT onboarding)
        redirectPath = `/${locale}`
      }
    }
    const response = NextResponse.redirect(new URL(redirectPath, req.url))
    return response
  }

  // Redirect unauthenticated users to login for protected routes
  // Skip redirect for public school-marketing routes on subdomains (admission portal, etc.)
  if (!isPublic && !isPublicSiteRoute && !isAuth && !authenticated) {
    const callbackUrl = url.pathname + url.search
    const loginUrl = new URL(`/${locale}/login`, req.url)
    loginUrl.searchParams.set("callbackUrl", callbackUrl)
    if (subdomain) {
      loginUrl.searchParams.set("context", "school")
      loginUrl.searchParams.set("subdomain", subdomain)
    }
    return NextResponse.redirect(loginUrl)
  }

  // A school-only path (live room, timetable, ...) opened on the bare root
  // (balqalam.com) has no page there and would 404 — and a reload of a live
  // room 404s the same way. The edge can't look up the school (the JWT carries
  // schoolId, not the subdomain), so hand a signed-in visitor to
  // /<lang>/my-school, which resolves it and forwards to
  // <school>.<root><next>. Unauthenticated visitors were already sent to login.
  if (
    authenticated &&
    isMainDomainHost(host) &&
    isTenantOnlyPath(pathWithoutLocale)
  ) {
    const mySchool = new URL(`/${locale}/my-school`, req.url)
    mySchool.searchParams.set(
      "next",
      `/${locale}${pathWithoutLocale}${url.search}`
    )
    return NextResponse.redirect(mySchool, 307)
  }

  // Role-based access control for authenticated users on protected routes
  // Check if user's role is allowed to access this route
  if (!isPublic && !isPublicSiteRoute && !isAuth && authenticated) {
    const role = getRoleFromCookie(req)

    // CRITICAL: SaaS Dashboard protection (main domain only, DEVELOPER required)
    // Main domain SaaS routes (/dashboard, /analytics, etc.) are DEVELOPER-only
    // School subdomain routes with same paths use school-dashboard (different file structure)
    if (!subdomain && role && isSaasDashboardRoute(pathForRouteCheck)) {
      if (role !== "DEVELOPER") {
        // Non-DEVELOPER trying to access SaaS dashboard on main domain
        // Redirect to access-denied (onboarding is only reachable via Get Started button)
        const accessDeniedUrl = `/${locale}/access-denied`
        const response = NextResponse.redirect(
          new URL(accessDeniedUrl, req.url)
        )
        response.headers.set("x-blocked-role", role)
        response.headers.set("x-blocked-route", pathForRouteCheck)
        response.headers.set(
          "x-blocked-reason",
          "saas-dashboard-developer-only"
        )
        return response
      }
    }

    // If role is available, check route permissions
    // If role is null (JWT decode failed), allow through - auth() in actions will verify
    if (role && !isRouteAllowedForRole(pathForRouteCheck, role)) {
      // Redirect to unauthorized page with context
      const unauthorizedUrl = `/${locale}/unauthorized`
      const response = NextResponse.redirect(new URL(unauthorizedUrl, req.url))
      // Set header for debugging/logging
      response.headers.set("x-blocked-role", role)
      response.headers.set("x-blocked-route", pathForRouteCheck)
      return response
    }
  }

  // Main domain handling (marketing/platform host of every root + localhost:
  // ed.databayt.org, balqalam.com, www.balqalam.com, localhost:3000)
  if (isMainDomainHost(host)) {
    if (!hasLocale) {
      url.pathname = `/${locale}${url.pathname}`
      const response = NextResponse.redirect(url)
      setLocaleCookie(response, req, locale)
      return response
    }
    return NextResponse.next()
  }

  // Subdomain handling (subdomain already detected earlier)
  if (subdomain) {
    if (!hasLocale) {
      url.pathname = `/${locale}${url.pathname}`
      const response = NextResponse.redirect(url)
      setLocaleCookie(response, req, locale)
      return response
    }

    // Don't rewrite auth routes - they exist globally at /[lang]/(auth)/*
    // NOT within subdomain structure /[lang]/s/[subdomain]/(auth)/*
    // GOTCHA: If you add auth routes to subdomain structure, users see 404
    // Same for public token-share pages (/invoice|report-card|certificate/
    // {token}) — they live at the app root, so a share link opened on a school
    // subdomain must NOT be rewritten into the tenant tree (it would 404).
    if (
      isAuth ||
      isPublicShareRoute(pathWithoutLocale) ||
      globalRootRoutes.includes(pathWithoutLocale)
    ) {
      const requestHeaders = new Headers(req.headers)
      requestHeaders.set("x-locale", locale)
      requestHeaders.set("x-subdomain", subdomain)
      const response = NextResponse.next({
        request: { headers: requestHeaders },
      })
      setLocaleCookie(response, req, locale)
      return response
    }

    // URL REWRITE: This is the core multi-tenant magic
    // User sees: school.databayt.org/dashboard
    // Server sees: school.databayt.org/en/s/school/dashboard
    // File lives at: src/app/[lang]/s/[subdomain]/(school-dashboard)/dashboard/page.tsx
    if (
      pathWithoutLocale.startsWith(`/s/${subdomain}/`) ||
      pathWithoutLocale === `/s/${subdomain}`
    ) {
      url.pathname = `/${locale}${pathWithoutLocale}`
    } else {
      url.pathname = `/${locale}/s/${subdomain}${pathWithoutLocale}`
    }

    const requestHeaders = new Headers(req.headers)
    requestHeaders.set("x-locale", locale)
    requestHeaders.set("x-subdomain", subdomain)
    const response = NextResponse.rewrite(url, {
      request: { headers: requestHeaders },
    })
    // Pass subdomain to downstream components via header
    // Consumed by: src/lib/tenant-context.ts getTenantContext()
    response.headers.set("x-subdomain", subdomain)
    setLocaleCookie(response, req, locale)
    return response
  }

  // Default: add locale if missing
  if (!hasLocale) {
    url.pathname = `/${locale}${url.pathname}`
    const response = NextResponse.redirect(url)
    setLocaleCookie(response, req, locale)
    return response
  }

  // Path already has locale — ensure cookie stays in sync
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set("x-locale", locale)
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  })
  setLocaleCookie(response, req, locale)
  return response
}

export const config = {
  // Exclude: _next, static files, and ALL API routes from middleware
  // /api/mobile/* is matched on purpose: the old-app-version check lives in
  // proxy(), which returns straight away for it. Every other API route stays out.
  matcher: ["/api/mobile/:path*", "/((?!_next/|api/|.*\\..*).*)"],
}
