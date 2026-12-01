"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import * as z from "zod"

import {
  getSubdomainFromHost,
  tenantOriginFromLocation,
} from "@/lib/root-domain"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { Skeleton } from "@/components/ui/skeleton"
import type { Dictionary } from "@/components/internationalization/dictionaries"

import { FormError } from "../error/form-error"
import { Social } from "../social"
import { createLoginSchema } from "../validation"
import {
  checkVerificationStatus,
  resendVerificationCode,
  verifyOTP,
} from "../verification/action"
import { login, type LoginContext, type LoginOptions } from "./action"

interface LoginFormProps extends React.ComponentPropsWithoutRef<"div"> {
  dictionary?: Dictionary
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@")
  if (!domain) return email
  const visible = local.slice(0, Math.min(2, local.length))
  return `${visible}${"*".repeat(Math.max(local.length - 2, 0))}@${domain}`
}

export const LoginForm = ({
  className,
  dictionary,
  ...props
}: LoginFormProps) => {
  const params = useParams()
  const lang = params.lang as string
  const router = useRouter()
  const searchParams = useSearchParams()
  const callbackUrl = searchParams.get("callbackUrl")
  const tenant = searchParams.get("tenant")
  // New context params for user flow distinction
  const context = (searchParams.get("context") as LoginContext) || "saas"
  const subdomainParam = searchParams.get("subdomain")

  // Detect subdomain from hostname as fallback (handles direct navigation to login)
  const subdomain = useMemo(() => {
    if (subdomainParam) return subdomainParam
    if (typeof window === "undefined") return null
    return getSubdomainFromHost(window.location.host)
  }, [subdomainParam])

  // Override context to "school" when subdomain is detected
  const effectiveContext = subdomain ? "school" : context

  // Get localized error messages
  const oauthError =
    dictionary?.messages?.errors?.auth?.emailAlreadyExists ||
    "Email already in use with different provider!"
  const urlError =
    searchParams.get("error") === "OAuthAccountNotLinked" ? oauthError : ""

  // Map server error codes to localized messages
  const authErrors = dictionary?.messages?.errors?.auth
  const validationMsgs = dictionary?.messages?.validation
  // On a school's page most people who are "not found" typed a personal
  // email: the school's logins are six-digit codes. Say so, instead of a bare
  // "account not found" that sends them to a reset link they cannot receive.
  const schoolAccountNotFound = (
    authErrors as { accountNotFoundSchool?: string } | undefined
  )?.accountNotFoundSchool
  const errorCodeMap: Record<string, string> = {
    EMAIL_NOT_FOUND:
      (subdomain
        ? (schoolAccountNotFound ??
          "No account with this login at this school. Sign in with the 6-digit code the school gave you, or ask the school office.")
        : undefined) ??
      authErrors?.accountNotFound ??
      validationMsgs?.accountNotFound ??
      "Account not found",
    INVALID_CREDENTIALS:
      authErrors?.invalidCredentials ??
      validationMsgs?.invalidCredentials ??
      "Invalid email or password",
    TOO_MANY_ATTEMPTS:
      authErrors?.tooManyAttempts ??
      "Too many wrong attempts. Wait 15 minutes, or ask the school office to reset your password.",
    ACCOUNT_SUSPENDED:
      (authErrors as { accountSuspended?: string } | undefined)
        ?.accountSuspended ??
      "This account is suspended. Contact the school office.",
    INVALID_CODE: validationMsgs?.invalidCode ?? "Invalid code",
    CODE_EXPIRED: validationMsgs?.codeExpired ?? "Code expired",
    INVALID_FIELDS: validationMsgs?.requiredField ?? "Invalid fields",
    SOMETHING_WENT_WRONG: authErrors?.sessionExpired
      ? "Something went wrong"
      : "Something went wrong",
  }
  const resolveError = (code: string) => errorCodeMap[code] ?? code

  const [showTwoFactor, setShowTwoFactor] = useState(false)
  const [mode, setMode] = useState<"login" | "verify">("login")
  const [verifyEmail, setVerifyEmail] = useState("")
  const [verifyPassword, setVerifyPassword] = useState("")
  const [error, setError] = useState<string | undefined>("")
  const [success, setSuccess] = useState<string | undefined>("")
  const [isPending, startTransition] = useTransition()
  const [otpValue, setOtpValue] = useState("")
  const [resendCooldown, setResendCooldown] = useState(0)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Handle tenant redirect after successful login
  useEffect(() => {
    const tenant = searchParams.get("tenant")

    if (tenant && success) {
      // Tenant dashboard on the current root domain (databayt.org / balqalam.com)
      window.location.href = `${tenantOriginFromLocation(tenant)}/dashboard`
    }
  }, [success, searchParams])

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  // Auto-login helper (used after email verification completes — identifier is
  // the user's verified email in this path)
  const autoLogin = useCallback(
    async (email: string, pwd: string) => {
      try {
        // The login action signs in server-side AND returns the redirect.
        // Never signIn() on the client first: once the session cookie exists
        // the proxy 307s any POST to /login, the action's reply is lost, and
        // a freshly verified applicant landed on /dashboard ("access denied")
        // instead of their callbackUrl (/application).
        const loginOptions: LoginOptions = {
          callbackUrl,
          context: effectiveContext,
          subdomain,
          locale: lang,
        }
        const loginResult = await login(
          { identifier: email, password: pwd },
          loginOptions
        )
        if (loginResult?.success) {
          if (loginResult.redirectUrl && !tenant) {
            window.location.href = loginResult.redirectUrl
          } else if (!tenant) {
            window.location.href = callbackUrl || `/${lang}`
          }
        } else {
          router.push(`/${lang}/login`)
        }
      } catch {
        router.push(`/${lang}/login`)
      }
    },
    [callbackUrl, effectiveContext, subdomain, lang, tenant, router]
  )

  // Polling for verification status
  useEffect(() => {
    if (mode !== "verify" || !verifyEmail) return

    pollingRef.current = setInterval(async () => {
      const { verified } = await checkVerificationStatus(verifyEmail)
      if (verified) {
        if (pollingRef.current) clearInterval(pollingRef.current)
        await autoLogin(verifyEmail, verifyPassword)
      }
    }, 3000)

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current)
    }
  }, [mode, verifyEmail, verifyPassword, autoLogin, dictionary])

  // Create localized schema (memoized to prevent recreation on every render)
  const LoginSchema = useMemo(() => {
    if (!dictionary) {
      // Fallback to legacy schema if dictionary not available
      return createLoginSchema({
        messages: {
          validation: {
            email: "Email is required",
            passwordRequired: "Password is required",
            identifierRequired: "Email or username is required",
            invalidIdentifier: "Enter a valid email or username",
          },
          toast: { success: {}, error: {}, warning: {}, info: {} },
          errors: {
            server: {},
            auth: {},
            tenant: {},
            resource: {},
            file: {},
            payment: {},
            integration: {},
          },
        },
      } as any)
    }
    return createLoginSchema(dictionary)
  }, [dictionary])

  const form = useForm<z.infer<typeof LoginSchema>>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      identifier: "",
      password: "",
    },
  })

  const handleOTPComplete = (code: string) => {
    if (code.length !== 4) return
    setError("")
    setSuccess("")

    startTransition(async () => {
      const result = await verifyOTP(verifyEmail, code)
      if (result.error) {
        setError(result.error)
        setOtpValue("")
      }
      if (result.success) {
        await autoLogin(verifyEmail, verifyPassword)
      }
    })
  }

  const handleResend = () => {
    if (resendCooldown > 0) return
    setError("")
    setSuccess("")

    startTransition(async () => {
      const result = await resendVerificationCode(verifyEmail, lang)
      if (result.error) setError(result.error)
      if (result.success) {
        setSuccess(result.success)
        setResendCooldown(90)
        setOtpValue("")
      }
    })
  }

  const onSubmit = (values: z.infer<typeof LoginSchema>) => {
    setError("")
    setSuccess("")

    // Construct callback URL with tenant if present
    let finalCallbackUrl = callbackUrl
    if (tenant && !finalCallbackUrl?.includes("tenant=")) {
      const separator = finalCallbackUrl?.includes("?") ? "&" : "?"
      finalCallbackUrl = `${finalCallbackUrl || "/dashboard"}${separator}tenant=${tenant}`
    }

    // Build login options with context for user flow distinction
    const loginOptions: LoginOptions = {
      callbackUrl: finalCallbackUrl,
      context: effectiveContext,
      subdomain,
      locale: lang,
    }

    startTransition(() => {
      login(values, loginOptions)
        .then((data) => {
          if (data?.error) {
            form.reset()
            setError(resolveError(data.error))
          }
          if (data?.success) {
            form.reset()
            setSuccess(data.success)
            sessionStorage.setItem("_onboard_pw", values.password)
            // Hard redirect to force full page reload → fresh session
            // Skip if tenant param present (handled by useEffect above)
            if (data.redirectUrl && !tenant) {
              window.location.href = data.redirectUrl
            }
          }
          if (data?.twoFactor) {
            setShowTwoFactor(true)
          }
          if (data?.needsVerification && data?.email) {
            setVerifyEmail(data.email)
            setVerifyPassword(values.password)
            setMode("verify")
            setResendCooldown(90)
          }
        })
        .catch(() => {
          setError(
            dictionary?.messages?.toast?.error?.generic ||
              "Something went wrong"
          )
        })
    })
  }

  // ── Verify mode ──
  if (mode === "verify") {
    return (
      <div
        className={cn(
          "flex min-w-[280px] flex-col gap-6 md:min-w-[350px]",
          className
        )}
        {...props}
      >
        <Card className="bg-background border-none shadow-none">
          <CardHeader className="text-center">
            <h4 className="mb-2">
              {dictionary?.auth?.verifyYourEmail || "Verify your email"}
            </h4>
            <p className="text-muted-foreground">
              {dictionary?.auth?.codeSentTo || "We sent a code to"}{" "}
              <strong>{maskEmail(verifyEmail)}</strong>
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-6">
              <div className="flex justify-center">
                <InputOTP
                  maxLength={4}
                  value={otpValue}
                  onChange={(val) => {
                    setOtpValue(val)
                    if (val.length === 4) handleOTPComplete(val)
                  }}
                  disabled={isPending}
                >
                  <InputOTPGroup>
                    <InputOTPSlot
                      index={0}
                      className="h-14 w-14 rounded-md border text-2xl"
                    />
                  </InputOTPGroup>
                  <InputOTPGroup>
                    <InputOTPSlot
                      index={1}
                      className="h-14 w-14 rounded-md border text-2xl"
                    />
                  </InputOTPGroup>
                  <InputOTPGroup>
                    <InputOTPSlot
                      index={2}
                      className="h-14 w-14 rounded-md border text-2xl"
                    />
                  </InputOTPGroup>
                  <InputOTPGroup>
                    <InputOTPSlot
                      index={3}
                      className="h-14 w-14 rounded-md border text-2xl"
                    />
                  </InputOTPGroup>
                </InputOTP>
              </div>

              <FormError message={error} />

              <div className="flex flex-col items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isPending || resendCooldown > 0}
                  onClick={handleResend}
                  type="button"
                >
                  {resendCooldown > 0
                    ? `${dictionary?.auth?.resendIn || "Resend in"} ${resendCooldown}s`
                    : dictionary?.auth?.resendCode || "Resend code"}
                </Button>

                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
                  onClick={() => {
                    setMode("login")
                    setError("")
                    setSuccess("")
                    setOtpValue("")
                    if (pollingRef.current) clearInterval(pollingRef.current)
                  }}
                >
                  {dictionary?.auth?.backToLogin || "Back to login"}
                </button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // ── Login mode ──
  return (
    <div
      className={cn(
        "flex min-w-[280px] flex-col gap-6 md:min-w-[350px]",
        className
      )}
      {...props}
    >
      <Card className="bg-background border-none shadow-none">
        <CardHeader className="text-center" />
        <CardContent className="hidden">
          <Suspense fallback={<Skeleton className="h-10 w-full" />}>
            <Social dictionary={dictionary} />
          </Suspense>
        </CardContent>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-6">
              <div className="muted after:border-border relative hidden text-center after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t">
                <span className="bg-background text-muted-foreground relative z-10 px-2">
                  {dictionary?.auth?.orContinueWith || "Or continue with"}
                </span>
              </div>

              <div className="grid gap-4">
                {showTwoFactor ? (
                  <FormField
                    control={form.control}
                    name="code"
                    render={({ field }) => (
                      <FormItem className="grid gap-2">
                        <FormControl>
                          <Input
                            {...field}
                            disabled={isPending}
                            placeholder={
                              dictionary?.auth?.twoFactorCode ||
                              "Two Factor Code"
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  <>
                    <FormField
                      control={form.control}
                      name="identifier"
                      render={({ field }) => (
                        <FormItem className="grid gap-2">
                          <FormControl>
                            <Input
                              {...field}
                              id="identifier"
                              type="text"
                              autoComplete="username"
                              inputMode="email"
                              spellCheck={false}
                              disabled={isPending}
                              placeholder={
                                (dictionary as any)?.auth
                                  ?.identifierPlaceholder ||
                                (dictionary as any)?.auth?.identifier ||
                                dictionary?.auth?.email ||
                                "Email or username"
                              }
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem className="grid gap-2">
                          <FormControl>
                            <Input
                              {...field}
                              id="password"
                              type="password"
                              disabled={isPending}
                              placeholder={
                                dictionary?.auth?.password || "Password"
                              }
                            />
                          </FormControl>
                          <Link
                            href={`/${lang}/reset`}
                            className="muted text-start underline-offset-4 hover:underline"
                          >
                            {dictionary?.auth?.forgotPassword ||
                              "Forgot password?"}
                          </Link>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </>
                )}

                <FormError message={error || urlError} />

                <Button
                  disabled={isPending}
                  type="submit"
                  className="h-11 w-full"
                >
                  {showTwoFactor
                    ? dictionary?.auth?.confirm || "Confirm"
                    : dictionary?.auth?.signIn || "Login"}
                </Button>
              </div>

              <div className="muted text-center">
                <Link
                  href={
                    callbackUrl
                      ? `/${lang}/join?callbackUrl=${encodeURIComponent(callbackUrl)}`
                      : `/${lang}/join`
                  }
                  className="underline-offset-4 hover:underline"
                >
                  {dictionary?.auth?.dontHaveAccount ||
                    "Don't have an account?"}
                </Link>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
