// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * An array of routes that are accessible to the public
 * These routes do not require authentication
 * @type {string[]}
 */
export const publicRoutes = [
  "/",
  "/new-verification",
  "/school",
  "/client",
  "/server",
  "/setting",
  "/features",
  "/pricing",
  "/brochure",
  "/community",
  "/docs",
  "/lumos",
  "/lumos/courses",
  // Public transcript verification (Phase 5 of Aldar parent portal).
  // Anyone with a transcript's verificationCode can confirm its
  // authenticity without an account — the page only renders the same
  // information that's already printed on the physical document.
  "/verify",
  // The homepage's own footer and FAQ both link to "الترخيص" — the font
  // licence — so these have to stay reachable without an account, the way
  // they are on the page this homepage mirrors.
  "/licenses",
  "/licenses-en",
  // Public marketing survey (lead-gen) — anyone can answer it.
  "/survey",
  // Play-listing legal pages: public, no account.
  "/privacy",
  "/delete-account",
  // NOTE: /onboarding is removed from public routes
  // Auth is now handled client-side in OnboardingContent for better UX
  // This allows the component to redirect with callback URL
]

/**
 * An array of routes that require authentication
 * Users must be logged in to access these routes
 * @type {string[]}
 */
export const protectedRoutes = ["/dashboard", "/profile", "/settings"]

/**
 * An array of routes that are used for authentication
 * These routes will redirect logged in users to /settings
 * @type {string[]}
 */
export const authRoutes = [
  "/login",
  "/join",
  "/error",
  "/reset",
  "/new-password",
  "/new-verification",
  "/reset",
]

/**
 * The prefix for API authentication routes
 * Routes that start with this prefix are used for API authentication purposes
 * @type {string}
 */
export const apiAuthPrefix = "/api/auth"

/**
 * The default redirect path after logging in
 * @type {string}
 */
export const DEFAULT_LOGIN_REDIRECT = "/"

// ============================================================================
// Role-Based Access Control (RBAC)
// ============================================================================

/**
 * User roles - must match Prisma UserRole enum
 * Inlined here to keep proxy.ts lightweight (Edge Function <1MB limit)
 */
export type Role =
  | "DEVELOPER" // Platform admin (across all schools)
  | "ADMIN" // School admin
  | "TEACHER"
  | "STUDENT"
  | "GUARDIAN"
  | "ACCOUNTANT" // School accountant/finance
  | "STAFF" // General school staff
  | "USER" // General user

// Announcement authoring surfaces (wizard, templates, archive, settings, config).
const STAFF_ANNOUNCEMENT_ROLES: Role[] = [
  "ADMIN",
  "TEACHER",
  "STAFF",
  "ACCOUNTANT",
  "DEVELOPER",
]

/**
 * Role-based route access matrix
 * Maps route patterns to allowed roles
 * Use "/*" suffix for wildcard matching (e.g., "/admin/*" matches "/admin/users")
 * Routes not in this map default to allowing all authenticated users
 */
export const roleRoutes: Record<string, Role[]> = {
  // ============================================================================
  // Admin-only routes (school configuration)
  // ============================================================================
  "/admin": ["ADMIN", "DEVELOPER"],
  "/admin/*": ["ADMIN", "DEVELOPER"],
  // The bare /settings page is personal (appearance, notifications, password,
  // language) and every role's sidebar links it. Without this exact entry the
  // "/settings/*" wildcard below also matches "/settings" itself and sends
  // every non-admin to /unauthorized.
  "/settings": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "USER",
    "DEVELOPER",
  ],
  "/settings/school": ["ADMIN", "DEVELOPER"],
  "/settings/branding": ["ADMIN", "DEVELOPER"],
  "/settings/academic": ["ADMIN", "DEVELOPER"],
  "/settings/terms": ["ADMIN", "DEVELOPER"],
  "/settings/periods": ["ADMIN", "DEVELOPER"],
  "/settings/grade-levels": ["ADMIN", "DEVELOPER"],
  "/settings/departments": ["ADMIN", "DEVELOPER"],
  "/settings/*": ["ADMIN", "DEVELOPER"],

  // ============================================================================
  // Admission routes (staff-side only — applicant PII, merit, bank settings)
  // Exact entries narrow admin-only tabs; the wildcard covers the rest.
  // ============================================================================
  // The index is the sidebar's landing for every admission role; the page
  // itself sends non-admin roles on to the Applications tab (campaigns are
  // admin-only). Keeping this admin-only made the sidebar entry a dead end
  // (/unauthorized) for STAFF and ACCOUNTANT.
  "/admission": ["ADMIN", "STAFF", "ACCOUNTANT", "DEVELOPER"],
  "/admission/settings": ["ADMIN", "DEVELOPER"],
  "/admission/merit": ["ADMIN", "STAFF", "DEVELOPER"],
  "/admission/leads": ["ADMIN", "STAFF", "DEVELOPER"],
  "/admission/*": ["ADMIN", "STAFF", "ACCOUNTANT", "DEVELOPER"],

  // ============================================================================
  // Finance routes (all authenticated users - role-specific views handled in UI)
  // ============================================================================
  "/finance": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/finance/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/fees": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/fees/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/invoice": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/invoice/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/receipt": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/receipt/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/banking": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/banking/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/salary": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/salary/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/payroll": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/payroll/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/budget": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/budget/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/expenses": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],
  "/expenses/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "ACCOUNTANT",
    "STAFF",
    "DEVELOPER",
  ],

  // ============================================================================
  // Academic management (admin & teachers)
  // ============================================================================
  "/teachers": ["ADMIN", "DEVELOPER"],
  "/teachers/*": ["ADMIN", "DEVELOPER"],
  "/subjects": ["ADMIN", "STAFF", "TEACHER", "STUDENT", "DEVELOPER"],
  "/subjects/catalog": ["ADMIN", "DEVELOPER"],
  "/subjects/catalog/*": ["ADMIN", "DEVELOPER"],
  "/subjects/contribute": ["ADMIN", "TEACHER", "DEVELOPER"],
  "/subjects/contribute/*": ["ADMIN", "TEACHER", "DEVELOPER"],
  "/subjects/contributions": ["ADMIN", "TEACHER", "DEVELOPER"],
  "/subjects/*": ["ADMIN", "STAFF", "TEACHER", "STUDENT", "DEVELOPER"],
  "/classrooms": ["ADMIN", "TEACHER", "DEVELOPER"],
  "/classrooms/*": ["ADMIN", "TEACHER", "DEVELOPER"],
  // The timetable block renders a read-only "Today"/"Full" lane for non-admins
  // (see permissions-config: STUDENT view_class, GUARDIAN view_child), so the
  // two view routes are exact entries. Exact match wins over the wildcard, which
  // stays admin-only — /generate, /settings, /conflicts and /analytics have no
  // page-level guard of their own.
  "/timetable": ["ADMIN", "TEACHER", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/timetable/full": ["ADMIN", "TEACHER", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/timetable/*": ["ADMIN", "TEACHER", "DEVELOPER"],
  "/exams": ["ADMIN", "TEACHER", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/exams/*": ["ADMIN", "TEACHER", "STUDENT", "GUARDIAN", "DEVELOPER"],
  // The listing itself is a read-only view for students and guardians — the
  // sidebar links it for both, and GradesContent scopes the rows to the
  // viewer's own student record / linked children. Sub-pages stay staff-only.
  "/grades": ["ADMIN", "TEACHER", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/grades/*": ["ADMIN", "TEACHER", "DEVELOPER"],
  // ONE assignments page, role-based: /assignments and /assignments/[id]
  // render staff, student and guardian views server-side (the detail page also
  // checks the viewer may open that assignment). Creating and editing
  // (/assignments/add/*) is staff-only. Longest-prefix wildcard wins, so the
  // `/assignments/add/*` entry beats `/assignments/*` for the wizard. PRINCIPAL
  // is not a role in this schema (UserRole has none); it will join the staff
  // lists when it exists.
  "/assignments": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/assignments/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/assignments/add": ["ADMIN", "TEACHER", "STAFF", "DEVELOPER"],
  "/assignments/add/*": ["ADMIN", "TEACHER", "STAFF", "DEVELOPER"],

  // ============================================================================
  // Student management (admin, teachers, staff + students/guardians for self-view)
  // ============================================================================
  "/students": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/students/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/parents": ["ADMIN", "TEACHER", "STAFF", "DEVELOPER"],
  "/parents/*": ["ADMIN", "TEACHER", "STAFF", "DEVELOPER"],
  // Parent self-service portal (singular). Distinct from `/parents` (plural,
  // staff-facing CRUD above). Guardians land here to follow up on their
  // children. DEVELOPER kept for cross-tenant debugging.
  "/parent": ["GUARDIAN", "DEVELOPER"],
  "/parent/*": ["GUARDIAN", "DEVELOPER"],

  // ============================================================================
  // Attendance (all school roles - role-specific views handled in UI)
  // ============================================================================
  "/attendance": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/attendance/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],

  // ============================================================================
  // Communication (all staff roles)
  // ============================================================================
  // Every school role reads announcements (the list and a single notice);
  // students and guardians get only the ones addressed to them — see
  // buildViewerAudienceWhere. Authoring surfaces stay staff-only.
  "/announcements": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/announcements/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],
  "/announcements/add/*": STAFF_ANNOUNCEMENT_ROLES,
  "/announcements/templates/*": STAFF_ANNOUNCEMENT_ROLES,
  "/announcements/archived/*": STAFF_ANNOUNCEMENT_ROLES,
  "/announcements/settings/*": STAFF_ANNOUNCEMENT_ROLES,
  "/announcements/config/*": STAFF_ANNOUNCEMENT_ROLES,
  // The school radio: every school role listens; only the staff who may write
  // for the whole school manage shows and episodes (MANAGE_ROLES in
  // school-dashboard/podcast/permissions.ts).
  "/podcast": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "USER",
    "DEVELOPER",
  ],
  "/podcast/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "USER",
    "DEVELOPER",
  ],
  "/podcast/manage": ["ADMIN", "STAFF", "DEVELOPER"],
  "/podcast/manage/*": ["ADMIN", "STAFF", "DEVELOPER"],
  // The school magazine: every school role reads; only the staff who may write
  // for the whole school manage issues (MANAGE_ROLES in
  // school-dashboard/magazine/permissions.ts).
  "/magazine": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "USER",
    "DEVELOPER",
  ],
  "/magazine/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "ACCOUNTANT",
    "STUDENT",
    "GUARDIAN",
    "USER",
    "DEVELOPER",
  ],
  "/magazine/manage": ["ADMIN", "STAFF", "DEVELOPER"],
  "/magazine/manage/*": ["ADMIN", "STAFF", "DEVELOPER"],
  "/messaging": ["ADMIN", "TEACHER", "STAFF", "ACCOUNTANT", "DEVELOPER"],
  "/messaging/*": ["ADMIN", "TEACHER", "STAFF", "ACCOUNTANT", "DEVELOPER"],
  "/whatsapp": ["ADMIN", "DEVELOPER"],
  "/whatsapp/*": ["ADMIN", "DEVELOPER"],

  // ============================================================================
  // Student/Guardian self-service routes
  // ============================================================================
  "/my-grades": ["STUDENT", "GUARDIAN", "DEVELOPER"],
  // "/my-attendance" - removed: unified into /attendance with role-based views
  "/my-fees": ["STUDENT", "GUARDIAN", "DEVELOPER"],
  // "/my-assignments" - removed: now a redirect to the role-based /assignments
  // (old links and the Android app still land on it, for every role)
  "/my-timetable": ["STUDENT", "GUARDIAN", "DEVELOPER"],

  // ============================================================================
  // Library (all authenticated users)
  // ============================================================================
  "/library": ["ADMIN", "TEACHER", "STAFF", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/library/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],

  // ============================================================================
  // Events (all authenticated users)
  // ============================================================================
  "/events": ["ADMIN", "TEACHER", "STAFF", "STUDENT", "GUARDIAN", "DEVELOPER"],
  "/events/*": [
    "ADMIN",
    "TEACHER",
    "STAFF",
    "STUDENT",
    "GUARDIAN",
    "DEVELOPER",
  ],

  // ============================================================================
  // Live classes (LiveKit video conferencing — all school roles)
  // ============================================================================
  "/live": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "STAFF",
    "ACCOUNTANT",
    "DEVELOPER",
  ],
  "/live/*": [
    "ADMIN",
    "TEACHER",
    "STUDENT",
    "GUARDIAN",
    "STAFF",
    "ACCOUNTANT",
    "DEVELOPER",
  ],

  // ============================================================================
  // Operator dashboard (DEVELOPER only)
  // ============================================================================
  "/operator": ["DEVELOPER"],
  "/operator/*": ["DEVELOPER"],
}

/**
 * SaaS Dashboard routes - DEVELOPER only (main domain only, not school subdomains)
 * These routes exist at the platform level (ed.databayt.org/dashboard)
 * NOT on school subdomains (school.databayt.org/dashboard uses school-dashboard)
 *
 * IMPORTANT: This is separate from roleRoutes because the same path ("/dashboard")
 * means different things on main domain vs subdomain:
 * - Main domain: SaaS dashboard (DEVELOPER only)
 * - Subdomain: School dashboard (school roles allowed)
 */
export const saasDashboardRoutes = [
  "/dashboard",
  "/analytics",
  "/kanban",
  "/sales",
  "/tenants",
  "/billing",
  "/domains",
  "/observability",
  "/product",
  "/catalog",
  "/users",
]

/**
 * Check if a route is a SaaS dashboard route (main domain only, DEVELOPER required)
 */
export function isSaasDashboardRoute(pathname: string): boolean {
  return saasDashboardRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  )
}

/**
 * Check if a route is allowed for a given role
 * @param pathname - The route pathname (without locale prefix)
 * @param role - The user's role
 * @returns true if the route is allowed, false otherwise
 */
export function isRouteAllowedForRole(pathname: string, role: Role): boolean {
  // DEVELOPER has access to everything (school-dashboard admin)
  if (role === "DEVELOPER") {
    return true
  }

  // Check exact match first
  if (roleRoutes[pathname]) {
    return roleRoutes[pathname].includes(role)
  }

  // Check wildcard patterns (longest prefix first, e.g. "/subjects/catalog/*" before "/subjects/*")
  const wildcardEntries = Object.entries(roleRoutes)
    .filter(([pattern]) => pattern.endsWith("/*"))
    .sort(([a], [b]) => b.length - a.length)

  for (const [pattern, allowedRoles] of wildcardEntries) {
    const basePattern = pattern.slice(0, -2) // Remove "/*"
    if (pathname.startsWith(basePattern + "/") || pathname === basePattern) {
      return allowedRoles.includes(role)
    }
  }

  // Default: allow all authenticated users for routes not in the matrix
  // This includes /dashboard, /profile, common school-dashboard features
  return true
}
