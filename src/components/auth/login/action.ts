"use server"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { cookies, headers } from "next/headers"
import { signIn } from "@/auth"
import { DEFAULT_LOGIN_REDIRECT } from "@/routes"
import { AuthError } from "next-auth"
import * as z from "zod"

import { touchActivity } from "@/lib/activity"
import { toAsciiDigits } from "@/lib/ascii-digits"
import { isBruteForceBlocked, logLoginAttempt } from "@/lib/audit-log"
import { platformFromHeaders } from "@/lib/client-info"
import { getClientIp } from "@/lib/client-ip"
import { db } from "@/lib/db"
import { passwordMatches } from "@/lib/password-match"
import { cookieDomainForHost, tenantOriginForHost } from "@/lib/root-domain"
import { getSchoolIdFromSubdomain } from "@/lib/tenant-context"
import {
  sendTwoFactorTokenEmail,
  sendVerificationEmail,
} from "@/components/auth/mail"
import {
  generateTwoFactorToken,
  generateVerificationToken,
} from "@/components/auth/tokens"
import { resolveLoginUser } from "@/components/auth/user"
import { LoginSchema } from "@/components/auth/validation"
import { getTwoFactorConfirmationByUserId } from "@/components/auth/verification/2f-confirmation"
import { getTwoFactorTokenByEmail } from "@/components/auth/verification/2f-token"

/**
 * Login Context - Distinguishes between SaaS and School marketing entry points
 *
 * CRITICAL BEHAVIOR:
 * - "saas": User logged in from SaaS marketing (ed.databayt.org)
 *   → Stay on SaaS marketing after login (unless callbackUrl specified)
 * - "school": User logged in from School marketing (demo.databayt.org)
 *   → Its staff land on /dashboard, students and guardians on their fees,
 *     anyone else stays on school marketing (unless callbackUrl specified)
 *
 * The ONLY path to /onboarding is via explicit callbackUrl (from "Get Started" button)
 */
/**
 * Does this school teach live classes? One indexed read of the school's
 * delivery mode: `online` (every section) or `hybrid` (some) count, `physical`
 * does not. A failed read answers false, so login never breaks on it and the
 * student keeps the fees redirect.
 */
async function schoolRunsLiveClasses(
  schoolId: string | undefined
): Promise<boolean> {
  if (!schoolId) return false
  try {
    const school = await db.school.findUnique({
      where: { id: schoolId },
      select: { conferenceDeliveryMode: true },
    })
    return (
      school?.conferenceDeliveryMode === "online" ||
      school?.conferenceDeliveryMode === "hybrid"
    )
  } catch (error) {
    console.error("[LOGIN-ACTION] live-class check failed:", error)
    return false
  }
}

export type LoginContext = "saas" | "school"

export interface LoginOptions {
  /** Explicit redirect URL (e.g., from "Get Started" or "Platform" link) */
  callbackUrl?: string | null
  /** Login context - determines where to stay after login */
  context?: LoginContext
  /** School subdomain (when context is "school") */
  subdomain?: string | null
  /** Locale for emails (default: "en") */
  locale?: string
}

export const login = async (
  values: z.infer<typeof LoginSchema>,
  callbackUrlOrOptions?: string | null | LoginOptions
) => {
  // Handle both legacy (string callbackUrl) and new (options object) signatures
  let callbackUrl: string | null | undefined
  let context: LoginContext = "saas"
  let subdomain: string | null | undefined
  let locale = "en"

  if (
    typeof callbackUrlOrOptions === "object" &&
    callbackUrlOrOptions !== null
  ) {
    callbackUrl = callbackUrlOrOptions.callbackUrl
    context = callbackUrlOrOptions.context || "saas"
    subdomain = callbackUrlOrOptions.subdomain
    locale = callbackUrlOrOptions.locale || "en"
  } else {
    callbackUrl = callbackUrlOrOptions
  }

  // Current request host → keep tenant redirects + cookies on the SAME root
  // domain the user logged in from (databayt.org vs balqalam.com)
  const requestHeaders = await headers()
  const requestHost =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host")

  const validatedFields = LoginSchema.safeParse(values)

  if (!validatedFields.success) {
    return { error: "INVALID_FIELDS" }
  }

  const { identifier, password, code } = validatedFields.data
  const trimmedIdentifier = toAsciiDigits(identifier.trim())
  const identifierIsEmail = trimmedIdentifier.includes("@")

  // Brute-force protection keys on the identifier before any user lookup, so
  // timing can't be used to enumerate valid usernames/emails. The school is
  // resolved from the subdomain (never the identifier), so it runs alongside
  // — from the tenant resolver's in-memory cache, usually with no query.
  // Six-digit login codes repeat across schools, so the lockout is counted
  // per school — and per address, which caps PIN sweeps across many codes.
  const [subdomainSchoolId, clientIp] = await Promise.all([
    subdomain ? getSchoolIdFromSubdomain(subdomain) : null,
    getClientIp(),
  ])
  const blocked = await isBruteForceBlocked(trimmedIdentifier, {
    schoolId: subdomainSchoolId,
    ip: clientIp,
  })
  if (blocked) {
    return { error: "TOO_MANY_ATTEMPTS" }
  }

  // Resolve schoolId from subdomain for tenant-aware user lookup
  const loginSchoolId: string | undefined = subdomainSchoolId ?? undefined

  const existingUser = await resolveLoginUser(
    trimmedIdentifier,
    password,
    loginSchoolId
  )

  // Email is optional for manually-added students (they log in with username),
  // so don't require it here — only a password and a User row.
  if (!existingUser || !existingUser.password) {
    await logLoginAttempt({
      email: trimmedIdentifier,
      success: false,
      failureReason: "USER_NOT_FOUND",
      schoolId: loginSchoolId ?? null,
      ip: clientIp,
      client: "web",
    })
    return { error: "EMAIL_NOT_FOUND" }
  }

  // Suspended: say so — but only to someone who knows the password, so the
  // message can't be used to probe which accounts are suspended.
  if (existingUser.isSuspended) {
    if (await passwordMatches(password, existingUser.password)) {
      return { error: "ACCOUNT_SUSPENDED" }
    }
  }

  // Email verification gate only makes sense when:
  // (a) the user signed in with their email address (not a username), AND
  // (b) the User row actually has an email that could receive a token, AND
  // (c) the email isn't a placeholder (`@school.local`, `@parent.local`), AND
  // (d) the person set their own password. `mustChangePassword` means a school
  //     admin minted it and handed it over — the admin vouches for them, and
  //     the email login must work exactly like the username login does.
  // Username logins and null-email logins bypass it — there's nothing to send.
  const hasRealEmail =
    !!existingUser.email && !existingUser.email.toLowerCase().endsWith(".local")
  if (
    !existingUser.emailVerified &&
    !existingUser.mustChangePassword &&
    identifierIsEmail &&
    hasRealEmail &&
    existingUser.email
  ) {
    const verificationToken = await generateVerificationToken(
      existingUser.email
    )

    await sendVerificationEmail(
      verificationToken.email,
      verificationToken.token,
      locale,
      undefined,
      verificationToken.code ?? undefined
    )

    return { needsVerification: true, email: existingUser.email }
  }

  if (existingUser.isTwoFactorEnabled && existingUser.email) {
    if (code) {
      const twoFactorToken = await getTwoFactorTokenByEmail(existingUser.email)

      if (!twoFactorToken) {
        return { error: "INVALID_CODE" }
      }

      if (twoFactorToken.token !== code) {
        return { error: "INVALID_CODE" }
      }

      const hasExpired = new Date(twoFactorToken.expires) < new Date()

      if (hasExpired) {
        return { error: "CODE_EXPIRED" }
      }

      await db.twoFactorToken.delete({
        where: { id: twoFactorToken.id },
      })

      const existingConfirmation = await getTwoFactorConfirmationByUserId(
        existingUser.id
      )

      if (existingConfirmation) {
        await db.twoFactorConfirmation.delete({
          where: { id: existingConfirmation.id },
        })
      }

      await db.twoFactorConfirmation.create({
        data: {
          userId: existingUser.id,
        },
      })
    } else {
      const twoFactorToken = await generateTwoFactorToken(existingUser.email)
      await sendTwoFactorTokenEmail(
        twoFactorToken.email,
        twoFactorToken.token,
        locale
      )

      return { twoFactor: true }
    }
  }

  // ============================================================================
  // SMART REDIRECT LOGIC - User Flow Distinction
  // ============================================================================
  //
  // CRITICAL RULES:
  // 1. /onboarding is ONLY reachable via explicit callbackUrl (from "Get Started" button)
  // 2. Login button alone → STAY on current marketing page (SaaS or School)
  // 3. Platform link → attempts /dashboard with membership check
  // 4. DEVELOPER role → always has access to SaaS dashboard
  //
  // ============================================================================

  // Extract locale from callbackUrl or default to 'ar'
  const redirectLocale = callbackUrl?.match(/\/(ar|en)(\/|$|\?)/)
    ? callbackUrl.match(/\/(ar|en)(\/|$|\?)/)?.[1]
    : locale || "ar"

  let finalRedirectUrl: string

  // CASE 1: Explicit callbackUrl provided (from "Get Started" or "Platform" link)
  if (
    callbackUrl &&
    callbackUrl !== "/" &&
    callbackUrl !== `/${redirectLocale}`
  ) {
    // Check if requesting /onboarding
    if (callbackUrl.includes("/onboarding")) {
      // Only "Get Started" button leads here - allow it
      finalRedirectUrl = callbackUrl
      console.log(
        "[LOGIN-ACTION] 🚀 Get Started flow - redirecting to onboarding:",
        {
          callbackUrl,
          finalRedirectUrl,
        }
      )
    }
    // Check if requesting /dashboard on school subdomain
    else if (callbackUrl.includes("/dashboard") && subdomain) {
      // User clicked "Platform" on school marketing
      // Check if user is a member of THIS school
      if (existingUser.schoolId) {
        // Membership without another query: the subdomain already resolved to
        // a school above, and a domain belongs to exactly one school.
        const isMember =
          !!loginSchoolId && existingUser.schoolId === loginSchoolId

        if (isMember) {
          // User is a member of this school - construct absolute URL on the
          // root domain the login came from
          const schoolBaseUrl = tenantOriginForHost(requestHost, subdomain)
          finalRedirectUrl = `${schoolBaseUrl}${callbackUrl}`
          console.log(
            "[LOGIN-ACTION] 🏫 School member accessing their dashboard:",
            {
              subdomain,
              userSchool: subdomain,
              finalRedirectUrl,
            }
          )
        } else {
          // User belongs to a DIFFERENT school - deny access
          finalRedirectUrl = `/${redirectLocale}/access-denied`
          console.log("[LOGIN-ACTION] ⛔ User belongs to different school:", {
            requestedSchool: subdomain,
            userSchoolId: existingUser.schoolId,
            finalRedirectUrl,
          })
        }
      } else if (existingUser.role === "DEVELOPER") {
        // DEVELOPER can access any school's dashboard
        finalRedirectUrl = callbackUrl
        console.log("[LOGIN-ACTION] 👑 DEVELOPER accessing school dashboard:", {
          subdomain,
          finalRedirectUrl,
        })
      } else {
        // User has no school - deny dashboard access
        finalRedirectUrl = `/${redirectLocale}/access-denied`
        console.log(
          "[LOGIN-ACTION] ⛔ User has no school - cannot access dashboard:",
          {
            requestedSchool: subdomain,
            finalRedirectUrl,
          }
        )
      }
    }
    // Check if requesting SaaS dashboard on main domain
    else if (callbackUrl.includes("/dashboard") && !subdomain) {
      if (existingUser.role === "DEVELOPER") {
        // DEVELOPER can access SaaS dashboard
        finalRedirectUrl = callbackUrl
        console.log("[LOGIN-ACTION] 👑 DEVELOPER accessing SaaS dashboard:", {
          finalRedirectUrl,
        })
      } else {
        // Non-DEVELOPER - deny SaaS dashboard access
        // School members should login from their school subdomain, not SaaS
        finalRedirectUrl = `/${redirectLocale}/access-denied`
        console.log(
          "[LOGIN-ACTION] ⛔ Non-DEVELOPER cannot access SaaS dashboard"
        )
      }
    }
    // Other callbackUrl - follow it
    else {
      finalRedirectUrl = callbackUrl
      console.log("[LOGIN-ACTION] 📍 Following explicit callbackUrl:", {
        callbackUrl,
      })
    }
  }
  // CASE 2: No callbackUrl - Login button clicked (stay on current page)
  else {
    // Determine where to "stay" based on context
    if (context === "school" && subdomain) {
      // Logged in from school marketing — stay on the same root domain
      const baseUrl = tenantOriginForHost(requestHost, subdomain)

      // STUDENT and GUARDIAN exist on the platform primarily to view + pay
      // their own fees. Sending them to school marketing forces a manual
      // navigation step that's caused real friction in the kingfahad pilot
      // (admin shares credentials → student logs in → lands on marketing →
      // gives up). Send them straight to /finance/fees/my instead.
      //
      // A STUDENT of a school that runs live classes (delivery mode online or
      // hybrid) comes for the classes, not the fees: they go to the dashboard,
      // where today's class and its Join sit first. GUARDIAN is unchanged.
      const role = existingUser.role
      const studentForLive =
        role === "STUDENT" && (await schoolRunsLiveClasses(loginSchoolId))
      if (studentForLive) {
        finalRedirectUrl = `${baseUrl}/${redirectLocale}/dashboard`
        console.log(
          "[LOGIN-ACTION] 🎥 STUDENT of a live-class school to dashboard:",
          { subdomain, role, finalRedirectUrl }
        )
      } else if (role === "STUDENT" || role === "GUARDIAN") {
        finalRedirectUrl = `${baseUrl}/${redirectLocale}/finance/fees/my`
        console.log("[LOGIN-ACTION] 💸 STUDENT/GUARDIAN to fees:", {
          subdomain,
          role,
          finalRedirectUrl,
        })
      } else if (
        existingUser.schoolId &&
        existingUser.schoolId === loginSchoolId
      ) {
        // Staff of THIS school (ADMIN, ACCOUNTANT, STAFF, TEACHER) go straight
        // to the dashboard. Landing them on marketing was the same friction
        // as above, seen again at alabidae: teachers logged in, saw the
        // public home page and asked how to reach "the platform".
        finalRedirectUrl = `${baseUrl}/${redirectLocale}/dashboard`
        console.log("[LOGIN-ACTION] 🏫 School staff to dashboard:", {
          subdomain,
          role,
          finalRedirectUrl,
        })
      } else {
        // Not a member of this school: stay on its marketing page.
        finalRedirectUrl = `${baseUrl}/${redirectLocale}`
        console.log("[LOGIN-ACTION] 🏠 Staying on school marketing:", {
          subdomain,
          finalRedirectUrl,
        })
      }
    } else {
      // Logged in from SaaS marketing
      if (existingUser.role === "DEVELOPER") {
        // DEVELOPER → auto-redirect to SaaS dashboard
        finalRedirectUrl = `/${redirectLocale}/dashboard`
        console.log(
          "[LOGIN-ACTION] 👑 DEVELOPER auto-redirect to SaaS dashboard:",
          {
            finalRedirectUrl,
          }
        )
      } else {
        // Non-DEVELOPER → stay on SaaS marketing
        finalRedirectUrl = `/${redirectLocale}`
        console.log("[LOGIN-ACTION] 🏠 Staying on SaaS marketing:", {
          finalRedirectUrl,
        })
      }
    }
  }

  try {
    await signIn("credentials", {
      identifier: trimmedIdentifier,
      password,
      schoolId: loginSchoolId || "",
      redirect: false,
    })

    // Sync authjs.role cookie immediately after signIn so the middleware
    // reads the correct role on the very first redirect.
    // Without this, a stale cookie from a prior session can cause access-denied.
    try {
      const cookieStore = await cookies()
      cookieStore.set("authjs.role", existingUser.role, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        domain: cookieDomainForHost(requestHost),
        maxAge: 24 * 60 * 60,
      })
    } catch {
      // cookies() may not be available — session callback will set it later
    }

    // Log successful login (fire-and-forget)
    const webPlatform = platformFromHeaders(requestHeaders)
    logLoginAttempt({
      email: trimmedIdentifier,
      success: true,
      schoolId: existingUser.schoolId,
      userAgent: requestHeaders.get("user-agent") ?? undefined,
      ip: clientIp,
      client: "web",
    })
    void touchActivity({
      userId: existingUser.id,
      schoolId: existingUser.schoolId,
      client: "web",
      platform: webPlatform,
    })

    return { success: "Login successful!", redirectUrl: finalRedirectUrl }
  } catch (error) {
    if (error instanceof AuthError) {
      await logLoginAttempt({
        email: trimmedIdentifier,
        success: false,
        failureReason: error.type,
        schoolId: existingUser.schoolId,
        ip: clientIp,
        client: "web",
      })
      switch (error.type) {
        case "CredentialsSignin":
          return { error: "INVALID_CREDENTIALS" }
        default:
          return { error: "SOMETHING_WENT_WRONG" }
      }
    }

    console.error("[LOGIN-ACTION] Unexpected error during signIn:", error)
    return { error: "An unexpected error occurred. Please try again." }
  }
}
