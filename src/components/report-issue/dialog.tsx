// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

/**
 * Report Issue dialog. kun holds the canonical copy; this hogwarts copy has
 * DIVERGED since 2026-09-13 (mobile sheet below) and must not be overwritten
 * by a plain re-sync from kun until the sheet is ported back.
 *
 * Two surfaces, one state machine:
 *
 *   ≥ 768px  — a centred Dialog: title, textarea, hint, captcha, Submit.
 *   < 768px  — a bottom sheet that is a blank page, like iPhone Notes: a
 *              slim bar with ✕ (close) and ✓ (send — dimmed until the draft
 *              is long enough), then one borderless textarea that starts at
 *              the top and fills down. The keyboard's Send key and ✓ both
 *              submit. Captcha, error and cooldown lines appear under the
 *              text only when they apply. A sent report closes the sheet and
 *              shows `ReportSentAlert`, which dismisses itself.
 *              The sheet is pinned to `window.visualViewport` (the only
 *              keyboard signal iOS Safari gives): focusing the textarea
 *              scrolls iOS's layout viewport up by the keyboard's height, and
 *              a sheet anchored to the layout viewport's bottom carried its
 *              first line off the top of the screen until the keyboard was
 *              dismissed (#415).
 *
 * Symmetric success: every accepted submission shows the same success toast
 * regardless of which bucket it landed in. Only verified-bucket results
 * surface the issue number (when the server action chooses to return it).
 *
 * Anti-abuse client-side mirror — the numbers come from ONE place,
 * `@/lib/report/limits`, so the submit button enables exactly when the server
 * will accept the text (hogwarts once enabled it on any text while the server
 * demanded 30 chars: the team got "Submitted. Thank you!" and no issue):
 *   - description ≥ minChars and ≥ minTokens for the reporter kind (HF1/HF6)
 *   - ≤ 2000 chars (HF2)
 *   - 60s cooldown after submit (HF9 — prevents the triple-click case)
 *   - Turnstile widget required when no session and a site key exists (HF3)
 *
 * Language comes from the `lang` prop, else the `[lang]` route param — never
 * from `document` at render time, which differed between server and client
 * and mis-hydrated the Arabic dialog. Direction is set on the portal content
 * explicitly because the portal mounts outside the page's `dir` wrapper.
 */
import * as React from "react"
import { useParams } from "next/navigation"
import { Bug, Check, Loader2, X } from "lucide-react"

import type { ReportClientContext } from "@/lib/report-service/client-context"
import { REPORT_LIMITS } from "@/lib/report/limits"
import { sanitizePageUrl } from "@/lib/report/sanitize"
import { useIsMobile } from "@/hooks/use-mobile"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet"

import { collectReportContext } from "./context"
import {
  REPORT_DICTIONARY,
  type ReportDict,
  type ReportLang,
} from "./dictionary"
import { EvidenceRow, useEvidence, type EvidenceAttachment } from "./evidence"
import { ReportSentAlert } from "./sent-alert"

type ReportCategory =
  | "visual"
  | "broken"
  | "data"
  | "slow"
  | "confusing"
  | "auth"
  | "i18n"
  | "other"

type SeverityHint = "low" | "medium" | "high" | "critical"

const COOLDOWN_MS = 60_000
const SUCCESS_CLOSE_MS = 1_500

type Status = "idle" | "loading" | "success" | "error"

export interface ReportIssueSubmitInput {
  description: string
  pageUrl: string
  /** Not asked of the reporter: omitted, and the service classifies by the words. */
  category?: ReportCategory
  reproSteps?: string
  expected?: string
  actual?: string
  severityHint?: SeverityHint
  viewport: string
  direction: "ltr" | "rtl"
  browser: string
  /** True when a picture or a screen recording is attached. */
  hasScreenshot: boolean
  captchaToken?: string
  /** The dialog's active language. */
  locale?: string
  /** What the page knows by itself (see ./context.ts). */
  context?: ReportClientContext
  consoleErrors?: string[]
  /** Uploaded evidence keys (signed-in users only). */
  attachments?: EvidenceAttachment[]
}

export interface ReportIssueSubmitResult {
  ok: boolean
  issueNumber?: number
}

export interface ReportIssueDialogProps {
  /** "text" = underlined link, "icon" = bug icon button. Default "text". */
  variant?: "text" | "icon"
  /** Active language. Defaults to the `[lang]` route param, then "en". */
  lang?: ReportLang
  /** True when the visitor is signed in. Controls captcha visibility AND the intake floor. */
  hasSession: boolean
  /** Server action invoked on submit. Should call runReportPipeline. */
  onSubmit: (input: ReportIssueSubmitInput) => Promise<ReportIssueSubmitResult>
  /** Turnstile site key. When absent the captcha block is hidden. */
  turnstileSiteKey?: string | undefined
  /** Sign-in link href used when prompting anonymous users. */
  signInHref?: string
  /** Per-key overrides for the built-in dictionary (mkan feeds its central dictionary through here). */
  strings?: Partial<ReportDict>
  /** Icon-variant styling hooks kept for mkan's header parity. */
  iconClassName?: string
  iconStrokeWidth?: number
}

export function ReportIssueDialog({
  variant = "text",
  lang,
  hasSession,
  onSubmit,
  turnstileSiteKey,
  signInHref = "/login",
  strings,
  iconClassName,
  iconStrokeWidth,
}: ReportIssueDialogProps): React.JSX.Element {
  const params = useParams<{ lang?: string }>()
  const effectiveLang: ReportLang =
    lang ?? (params?.lang === "ar" ? "ar" : "en")
  const dir = effectiveLang === "ar" ? "rtl" : "ltr"
  const t = React.useMemo<ReportDict>(
    () => ({ ...REPORT_DICTIONARY[effectiveLang], ...strings }),
    [effectiveLang, strings]
  )
  const isMobile = useIsMobile()
  const limits = hasSession
    ? REPORT_LIMITS.authenticated
    : REPORT_LIMITS.anonymous

  const [open, setOpen] = React.useState(false)
  const [description, setDescription] = React.useState("")
  const [captchaToken, setCaptchaToken] = React.useState<string | null>(null)
  const [status, setStatus] = React.useState<Status>("idle")
  const [issueNumber, setIssueNumber] = React.useState<number | undefined>(
    undefined
  )
  const [cooldownUntil, setCooldownUntil] = React.useState<number | null>(null)
  const [sentOpen, setSentOpen] = React.useState(false)
  const [sentBody, setSentBody] = React.useState("")
  const cooldownActive = useCooldown(cooldownUntil)
  const evidence = useEvidence(hasSession, t)

  // The chatbot's "Report a problem" opens this with the member's own
  // question to edit — never the chat: reports land in a public repo.
  // (hogwarts only: this dialog diverged from kun's on purpose.)
  React.useEffect(() => {
    const onOpen = (event: Event) => {
      const text = (event as CustomEvent<{ description?: string }>).detail
        ?.description
      if (typeof text === "string") setDescription(text.slice(0, 2000))
      setOpen(true)
    }
    window.addEventListener("open-report-issue", onOpen)
    return () => window.removeEventListener("open-report-issue", onOpen)
  }, [])

  const trimmed = description.trim()
  const charCount = trimmed.length
  const tokenCount = React.useMemo(
    () => countMeaningfulTokens(trimmed),
    [trimmed]
  )
  const meetsMin =
    charCount >= limits.minChars && tokenCount >= limits.minTokens
  const needsCaptcha = !hasSession && Boolean(turnstileSiteKey)
  const canSubmit =
    meetsMin &&
    status !== "loading" &&
    !cooldownActive &&
    (!needsCaptcha || Boolean(captchaToken))

  const submit = React.useCallback(async () => {
    if (!canSubmit) return
    setStatus("loading")

    let attachments: EvidenceAttachment[] | undefined
    if (hasSession && evidence.count > 0) {
      try {
        attachments = await evidence.upload()
      } catch {
        evidence.setUploadError()
        setStatus("error")
        return
      }
    }

    // Never blocks the send: a failure here is an empty context.
    const meta = await collectReportContext()

    const payload: ReportIssueSubmitInput = {
      description,
      // Origin and path only. This dialog is also on the pages an emailed
      // link opens (`/new-password?token=…`); the server strips the query
      // again, but the token should never leave the browser in the first place.
      pageUrl:
        typeof window !== "undefined"
          ? sanitizePageUrl(window.location.href)
          : "",
      viewport:
        typeof window !== "undefined"
          ? `${window.innerWidth}x${window.innerHeight}`
          : "0x0",
      direction: dir,
      browser: typeof navigator !== "undefined" ? navigator.userAgent : "",
      hasScreenshot:
        attachments?.some((a) => a.kind === "image" || a.kind === "video") ??
        false,
      captchaToken: captchaToken ?? undefined,
      attachments,
      locale: effectiveLang,
      context: meta.context,
      consoleErrors: meta.consoleErrors,
    }

    try {
      const res = await onSubmit(payload)
      if (res.ok) {
        setCooldownUntil(Date.now() + COOLDOWN_MS)
        setDescription("")
        evidence.clear()
        setCaptchaToken(null)
        if (isMobile) {
          // The sheet slides away as the confirmation card zooms in.
          setSentBody(
            res.issueNumber
              ? t.sentBodyWithId.replace("{id}", String(res.issueNumber))
              : t.sentBody
          )
          setOpen(false)
          setStatus("idle")
          setSentOpen(true)
        } else {
          setStatus("success")
          setIssueNumber(res.issueNumber)
        }
      } else {
        setStatus("error")
      }
    } catch {
      setStatus("error")
    }
  }, [
    canSubmit,
    captchaToken,
    description,
    dir,
    effectiveLang,
    evidence,
    hasSession,
    isMobile,
    onSubmit,
    t,
  ])

  // Success closes the surface on its own after a beat.
  React.useEffect(() => {
    if (status !== "success") return
    const id = setTimeout(() => {
      setOpen(false)
      setStatus("idle")
      setIssueNumber(undefined)
    }, SUCCESS_CLOSE_MS)
    return () => clearTimeout(id)
  }, [status])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      evidence.stopRecording()
      setStatus("idle")
      setIssueNumber(undefined)
    }
  }

  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void submit()
    }
  }

  // Mobile: the keyboard's Send key submits. Enter never inserts a newline
  // there (a key labelled Send must not), and a draft below the floor simply
  // stays put — the dimmed arrow is the signal, there is no hint label.
  const onMobileKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (canSubmit) void submit()
  }

  const successMessage = issueNumber
    ? t.successWithId.replace("{id}", String(issueNumber))
    : t.success

  // Empty and short both show the counter ("0/30 characters"); the placeholder
  // already says what to type, so repeating it as the hint reads as an echo.
  const hint = !meetsMin
    ? charCount < limits.minChars
      ? t.descriptionHint
          .replace("{count}", String(charCount))
          .replace("{min}", String(limits.minChars))
      : t.minHint.replace("{min}", String(limits.minChars))
    : isMobile
      ? t.readyHintMobile
      : t.readyHint

  const shared = {
    t,
    dir,
    description,
    setDescription,
    onComposerKeyDown,
    onMobileKeyDown,
    submit,
    canSubmit,
    status,
    cooldownActive,
    successMessage,
    hint,
    evidence: hasSession ? (
      <EvidenceRow evidence={evidence} t={t} busy={status === "loading"} />
    ) : null,
    captcha: needsCaptcha ? (
      <TurnstileSlot
        siteKey={turnstileSiteKey as string}
        onSuccess={setCaptchaToken}
        hint={t.captchaHint}
        linkText={t.captchaLink}
        linkHref={signInHref}
      />
    ) : null,
  } satisfies SurfaceProps

  return (
    <>
      <TriggerButton
        variant={variant}
        label={t.triggerText}
        ariaLabel={t.triggerAriaLabel}
        onClick={() => setOpen(true)}
        iconClassName={iconClassName}
        iconStrokeWidth={iconStrokeWidth}
      />

      {isMobile ? (
        <MobileSheet open={open} onOpenChange={handleOpenChange} {...shared} />
      ) : (
        <DesktopDialog
          open={open}
          onOpenChange={handleOpenChange}
          {...shared}
        />
      )}

      <ReportSentAlert
        open={sentOpen}
        onOpenChange={setSentOpen}
        dir={dir}
        title={t.sentTitle}
        body={sentBody}
      />
    </>
  )
}
// ─── surfaces ──────────────────────────────────────────────────────────────

interface SurfaceProps {
  t: ReportDict
  dir: "ltr" | "rtl"
  description: string
  setDescription: (v: string) => void
  onComposerKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onMobileKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  submit: () => Promise<void>
  canSubmit: boolean
  status: Status
  cooldownActive: boolean
  successMessage: string
  hint: string
  captcha: React.ReactNode
  evidence: React.ReactNode
}

interface OpenProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const inputClass =
  "border-input placeholder:text-muted-foreground focus-visible:ring-ring w-full rounded-md border bg-transparent px-3 py-2 text-sm focus-visible:ring-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"

function DesktopDialog({
  open,
  onOpenChange,
  t,
  dir,
  description,
  setDescription,
  onComposerKeyDown,
  submit,
  canSubmit,
  status,
  cooldownActive,
  successMessage,
  hint,
  captcha,
  evidence,
}: SurfaceProps & OpenProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir={dir} className="sm:max-w-md">
        <DialogHeader className={dir === "rtl" ? "sm:text-right" : undefined}>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.description}</DialogDescription>
        </DialogHeader>

        <textarea
          className={`${inputClass} min-h-[120px]`}
          placeholder={t.descriptionPlaceholder}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={onComposerKeyDown}
          maxLength={REPORT_LIMITS.maxChars}
          autoFocus
          aria-label={t.title}
        />
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {hint}
        </p>

        {evidence}

        {captcha}

        {status === "error" && (
          <p className="text-destructive text-sm" role="alert">
            {t.error}
          </p>
        )}
        {cooldownActive && status !== "success" && (
          <p className="text-muted-foreground text-xs">{t.cooldown}</p>
        )}

        {status === "success" ? (
          <p className="text-sm text-green-600" role="status">
            {successMessage}
          </p>
        ) : (
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {status === "loading" ? t.submitting : t.submit}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}

function MobileSheet({
  open,
  onOpenChange,
  t,
  dir,
  description,
  setDescription,
  onMobileKeyDown,
  submit,
  canSubmit,
  status,
  cooldownActive,
  captcha,
  evidence,
}: SurfaceProps & OpenProps) {
  const frame = useVisualViewportFrame(open)
  const hasNotice = status === "error" || cooldownActive || Boolean(captcha)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        dir={dir}
        className="bg-background h-[calc(100dvh-2.5rem)] gap-0 rounded-t-[2rem] border-0 p-0 [&>button]:hidden"
        // Pinned to what is actually visible: 2.5rem below the visual
        // viewport's top, down to the keyboard's edge.
        style={
          frame
            ? {
                top: frame.top + SHEET_TOP_GAP,
                bottom: "auto",
                height: frame.height - SHEET_TOP_GAP,
              }
            : undefined
        }
      >
        <SheetTitle className="sr-only">{t.title}</SheetTitle>
        <SheetDescription className="sr-only">{t.description}</SheetDescription>

        {/* A blank page, like Notes: a slim bar with close and send, then the
            text starts at the top and flows down. */}
        <div className="flex h-full flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between px-3">
            <SheetClose
              className="text-muted-foreground hover:bg-accent inline-flex size-10 items-center justify-center rounded-full"
              aria-label={t.close}
            >
              <X className="size-5" aria-hidden />
            </SheetClose>
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSubmit}
              aria-label={t.send}
              className="bg-primary text-primary-foreground inline-flex size-10 items-center justify-center rounded-full transition-opacity disabled:opacity-30"
            >
              {status === "loading" ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <Check className="size-5" aria-hidden />
              )}
            </button>
          </div>
          <textarea
            className="text-foreground placeholder:text-muted-foreground min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-5 pt-1 pb-4 text-[17px] leading-6 outline-none"
            placeholder={t.composerPlaceholder}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={onMobileKeyDown}
            maxLength={REPORT_LIMITS.maxChars}
            autoFocus
            aria-label={t.title}
            enterKeyHint="send"
          />
          {evidence && <div className="shrink-0 px-5 pb-3">{evidence}</div>}
          {hasNotice && (
            <div
              className="text-muted-foreground shrink-0 space-y-2 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm"
              aria-live="polite"
            >
              {captcha}
              {status === "error" && (
                <p className="text-destructive" role="alert">
                  {t.error}
                </p>
              )}
              {cooldownActive && <p>{t.cooldown}</p>}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── internals ─────────────────────────────────────────────────────────────

function TriggerButton({
  variant,
  label,
  ariaLabel,
  onClick,
  iconClassName,
  iconStrokeWidth,
}: {
  variant: "text" | "icon"
  label: string
  ariaLabel: string
  onClick: () => void
  iconClassName?: string
  iconStrokeWidth?: number
}) {
  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={
          iconClassName
            ? "hover:bg-accent/50 inline-flex h-8 w-8 items-center justify-center rounded-full"
            : "hover:bg-accent inline-flex h-9 w-9 items-center justify-center rounded-md"
        }
      >
        <Bug
          className={iconClassName || "h-4 w-4"}
          strokeWidth={iconStrokeWidth}
        />
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline cursor-pointer font-medium underline underline-offset-4"
    >
      {label}
    </button>
  )
}

interface TurnstileSlotProps {
  siteKey: string
  onSuccess: (token: string) => void
  hint: string
  linkText: string
  linkHref: string
}

/**
 * Lazy at module scope: a component created inside render is a new type on
 * every render and remounts the widget. The captcha bundle still loads only
 * the first time an anonymous reporter opens the dialog.
 */
const Turnstile = React.lazy(async () => {
  const mod = await import("@marsidev/react-turnstile")
  return { default: mod.Turnstile }
})

function TurnstileSlot({
  siteKey,
  onSuccess,
  hint,
  linkText,
  linkHref,
}: TurnstileSlotProps) {
  return (
    <div className="space-y-2">
      <React.Suspense fallback={<div className="h-16" />}>
        <Turnstile
          siteKey={siteKey}
          onSuccess={onSuccess}
          options={{ size: "flexible", theme: "auto" }}
        />
      </React.Suspense>
      <p className="text-muted-foreground text-xs">
        {hint}{" "}
        <a className="underline" href={linkHref}>
          {linkText}
        </a>
      </p>
    </div>
  )
}

/**
 * Mirror of the server's HF6 token count so the send button never enables on
 * "asdf asdf asdf" — the server would silently reject it and the user would
 * see a success toast for nothing.
 */
function countMeaningfulTokens(text: string): number {
  return new Set(
    text
      .toLowerCase()
      .replace(/[ً-ٰ]/g, "")
      .split(/[\s\p{P}]+/u)
      .filter((token) => token.length >= 2)
  ).size
}

/**
 * True while the cooldown `until` (epoch ms) is still running. The render
 * stays pure: no clock read, only "which cooldown has already lapsed", which
 * the timer records so the submit button comes back on its own.
 */
function useCooldown(until: number | null): boolean {
  const [lapsed, setLapsed] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (until === null) return
    const remaining = Math.max(0, until - Date.now())
    const id = setTimeout(() => setLapsed(until), remaining + 50)
    return () => clearTimeout(id)
  }, [until])
  return until !== null && lapsed !== until
}

/** Space above the sheet, so the page behind still shows as a sliver. */
const SHEET_TOP_GAP = 40

type ViewportFrame = { top: number; height: number }

/**
 * The visible part of the screen, in layout-viewport coordinates — where a
 * `position: fixed` element has to go to sit above the keyboard. `null` when
 * closed or unsupported (the sheet's own `100dvh` height applies then).
 *
 * Replaces a bottom padding of `innerHeight - vv.height - vv.offsetTop`: on
 * iOS that expression is ~0 exactly when the keyboard is up, because iOS
 * scrolls the layout viewport (`offsetTop`) instead of shrinking it.
 */
function useVisualViewportFrame(active: boolean): ViewportFrame | null {
  const [frame, setFrame] = React.useState<ViewportFrame | null>(null)
  React.useEffect(() => {
    if (!active || typeof window === "undefined") return
    const vv = window.visualViewport
    if (!vv) return
    const update = () =>
      setFrame({ top: Math.round(vv.offsetTop), height: Math.round(vv.height) })
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
      setFrame(null)
    }
  }, [active])
  return active ? frame : null
}
