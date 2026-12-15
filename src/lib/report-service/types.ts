// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { ReportClientContext } from "./client-context"

export const CATEGORIES = [
  "visual",
  "broken",
  "data",
  "slow",
  "confusing",
  "auth",
  "i18n",
  "other",
] as const
export type ServiceCategory = (typeof CATEGORIES)[number]

/** What the dialog (or the phone) sends to the server, before the server adds who is reporting. */
export interface ReportServiceInput {
  description: string
  pageUrl?: string
  /** Omitted when the reporter was not asked: the service classifies by the words. */
  category?: string
  reproSteps?: string
  expected?: string
  actual?: string
  severityHint?: string
  viewport?: string
  direction?: string
  /** The user agent string. */
  browser?: string
  locale?: string
  captchaToken?: string
  attachments?: unknown
  context?: unknown
  consoleErrors?: unknown
}

/** Resolved on the server from the session or the bearer token; never the browser's claim. */
export interface ReportServiceReporter {
  id: string
  email?: string | null
  role?: string | null
}

export interface ReportServiceMeta {
  /** The visitor's IP, forwarded so the service rate-limits people, not our server. */
  ip?: string
  tenantId?: string | null
  /** Phone route: the surface to assume when the body names none. */
  defaultSurface?: ReportClientContext["surface"]
}

export type SendOutcome =
  | {
      ok: true
      ref: string
      status: "received" | "filed"
      issue?: { number: number; url: string }
    }
  /** `invalid`: the service refused the body itself (422); `unavailable`: anything else, including no config. */
  | { ok: false; reason: "invalid" | "unavailable" | "unconfigured" }
