/**
 * The two transports a wave message can take, shared by tick.ts (touch 1) and
 * followups.ts (touch 2) so there is ONE path to a school.
 *
 *   email     SMTP through the sales@ mailbox (Namecheap Private Email), or
 *             Resend as the fallback. Always from sales@databayt.org, replies
 *             to a mailbox a person reads — sales@ itself by default.
 *   line      (whatsapp lane, `--transport=line` or SALES_LINE=1) the sales line in the
 *             app: POST {SALES_LINE_URL}/api/sales/send. Every message passes
 *             `checkSendGate` first (approved, not superseded, hash unchanged,
 *             sending hours, daily cap, line not paused). A 503 leaves the
 *             card path below as the fallback.
 *   whatsapp  No direct send exists (the Evolution instance is down): the
 *             message rides `outreachMessage` on a stage flip that fires the
 *             "School shortlisted → outreach" workflow, which posts a card
 *             with a wa.me link; a PERSON sends it.
 */
import nodemailer from "nodemailer"

import {
  checkSendGate,
  countSentToday,
  jitterMs,
  type Approval,
  type LineReceipt,
  type LineStatus,
} from "@/lib/funnel/send-gate"

import type { TwentyClient } from "../crm/twenty-rest"
import { keychainPassword, MAIL_HOST, SALES_MAILBOX } from "./mailbox"
import { fileSentCopy } from "./sent-copy"
import { loadAllLedgers } from "./store"

export const WORKFLOW_NAME = "School shortlisted → outreach"

export async function workflowIsActive(t: TwentyClient): Promise<boolean> {
  try {
    const wfRes = await t.rest<{
      data?: { workflows?: Array<{ id: string; name: string }> }
    }>("GET", "workflows?limit=50")
    const wf = (wfRes?.data?.workflows ?? []).find(
      (w) => w.name === WORKFLOW_NAME
    )
    if (!wf) return false
    const vRes = await t.rest<{
      data?: { workflowVersions?: Array<{ status: string }> }
    }>("GET", `workflowVersions?limit=20&filter=workflowId[eq]:${wf.id}`)
    return (vRes?.data?.workflowVersions ?? []).some(
      (v) => v.status === "ACTIVE"
    )
  } catch {
    return false
  }
}

/**
 * Display name follows the variant's language; the ADDRESS is always sales@,
 * the mailbox replies are read from (stop-on-reply depends on it). `--from=`
 * still overrides.
 */
export const fromFor = (lang: "ar" | "en", override = "") =>
  override ||
  (lang === "en"
    ? `Databayt · Balqalam <${SALES_MAILBOX}>`
    : `Databayt · بالقلم <${SALES_MAILBOX}>`)

export type Transport = "smtp" | "resend"

/**
 * `--transport=smtp|resend` wins, then FUNNEL_TRANSPORT; with neither, smtp when
 * the sales@ Keychain password is present, else resend. Pure: the password check
 * is injected. The env pin exists because that password also opens IMAP: the
 * mailbox can be readable while Private Email refuses to send from it.
 */
export function chooseTransport(
  requested: string,
  hasPassword: boolean
): Transport {
  const r = requested.trim().toLowerCase()
  if (r === "smtp" || r === "resend") return r
  return hasPassword ? "smtp" : "resend"
}

export const transportFlag = (
  argvList: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env
): string =>
  argvList.find((a) => a.startsWith("--transport="))?.split("=")[1] ??
  (env.FUNNEL_TRANSPORT ?? "").trim().toLowerCase()

/** The transport this run would use (reads the Keychain only when needed). */
let passwordPresent: boolean | undefined
export function resolveTransport(argvList: string[] = process.argv): Transport {
  const req = transportFlag(argvList)
  if (req === "smtp" || req === "resend") return req
  passwordPresent ??= !!keychainPassword()
  return chooseTransport("", passwordPresent)
}

/** "Name <a@b.c>" → "a@b.c"; a bare address passes through. */
const bareAddress = (from: string) =>
  (from.match(/<([^>]+)>/)?.[1] ?? from).trim()

async function sendSmtp(
  to: string,
  subject: string,
  text: string,
  from: string,
  replyTo: string
): Promise<string> {
  const pass = keychainPassword()
  if (!pass) throw new Error("smtp: the sales@ Keychain password is missing")
  const transporter = nodemailer.createTransport({
    host: MAIL_HOST,
    port: 465,
    secure: true,
    auth: { user: bareAddress(SALES_MAILBOX), pass },
  })
  // Built once, so the copy in Sent is the message the school got, id included.
  const built = await nodemailer
    .createTransport({ streamTransport: true, buffer: true, newline: "windows" })
    .sendMail({ from, to, replyTo, subject, text })
  const raw = built.message as Buffer
  try {
    await transporter.sendMail({ envelope: { from: bareAddress(from), to: [to] }, raw })
  } finally {
    transporter.close()
  }
  await fileSentCopy(raw, pass)
  return built.messageId ?? "?"
}

async function sendResend(
  to: string,
  subject: string,
  text: string,
  from: string,
  replyTo: string
): Promise<string> {
  const key = (process.env.RESEND_API_KEY ?? "").trim()
  if (!key) throw new Error("RESEND_API_KEY missing")
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ from, to, reply_to: replyTo, subject, text }),
  })
  const json = (await res.json().catch(() => ({}))) as {
    id?: string
    message?: string
  }
  if (!res.ok) throw new Error(`Resend ${res.status}: ${json.message ?? ""}`)
  return json.id ?? "?"
}

export async function sendEmailTouch(
  to: string,
  subject: string,
  text: string,
  from: string,
  replyTo: string
): Promise<string> {
  return resolveTransport() === "smtp"
    ? sendSmtp(to, subject, text, from, replyTo)
    : sendResend(to, subject, text, from, replyTo)
}

// ── The sales line (hogwarts#597) ───────────────────────────────────────────

export const salesLineUrl = (): string =>
  (process.env.SALES_LINE_URL ?? "").trim().replace(/\/+$/, "") ||
  "https://balqalam.com"

/** The sales number was restricted twice. A new opener goes by email; WhatsApp only answers (hogwarts#643). */
export const LINE_CLOSED: boolean = true

/** `--transport=line` or SALES_LINE=1: the whatsapp lane goes through the line, not a card. */
export const lineWanted = (argvList: string[] = process.argv): boolean =>
  transportFlag(argvList) === "line" ||
  (process.env.SALES_LINE ?? "").trim() === "1"

/** `--no-jitter` is for tests only: it removes the 3-7 minute pause. */
export const jitterWanted = (argvList: string[] = process.argv): boolean =>
  !argvList.includes("--no-jitter")

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** The line answered 503 (or could not be reached): the card path takes over. */
export class LineDown extends Error {}
/** The line said no (423): paused or the wave is stopped. */
export class LineRefused extends Error {
  constructor(public reason: string) {
    super(reason)
  }
}

/** The line said no for this one school (409/422): skip it, keep the run. */
export class LineRowRefused extends Error {
  constructor(public reason: string) {
    super(reason)
  }
}

async function lineFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const secret = (process.env.SALES_LINE_SECRET ?? "").trim()
  if (!secret) throw new Error("SALES_LINE_SECRET is missing — the line refuses an unsigned call")
  let res: Response
  try {
    res = await fetch(`${salesLineUrl()}${path}`, {
      ...init,
      headers: { "content-type": "application/json", "x-sales-key": secret, ...(init.headers ?? {}) },
    })
  } catch (e) {
    throw new LineDown(`line unreachable: ${e instanceof Error ? e.message : e}`)
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (res.status === 503) throw new LineDown(body.error ?? "line_down")
  if (res.status === 423 || res.status === 429)
    throw new LineRefused(body.error ?? "refused")
  // Per-school refusals (opted out, already replied, bad number): skip the row.
  if (res.status === 409 || res.status === 422)
    throw new LineRowRefused(body.error ?? "refused")
  if (!res.ok) throw new Error(`line ${path} ${res.status}: ${body.error ?? ""}`)
  return body as T
}

export const getLine = () => lineFetch<LineStatus>("/api/sales/line")
export const getReceipts = (wave: string) =>
  lineFetch<LineReceipt[]>(`/api/sales/receipts?wave=${encodeURIComponent(wave)}`)

export interface LineSend {
  wave: string
  companyId: string
  variantId: string
  touch: number
  /** E.164 */
  to: string
  text: string
  /** The approved hash of the variant (proposal.approved.bodyHashes). */
  bodyHash: string
  /** checkApproval / checkFollowUp already evaluated by the caller. */
  approval: Approval
}

export type LineOutcome =
  | { kind: "sent"; messageId: string }
  | { kind: "refused"; why: string; scope: "row" | "run" }
  | { kind: "down"; why: string }

/**
 * One message through the line: gate, then POST. The gate reads the line's
 * live status and the ledgers every call, so the daily count includes what
 * this very pass sent a minute ago.
 */
export async function sendThroughLine(m: LineSend, now = new Date()): Promise<LineOutcome> {
  // The server refuses too; saying it here keeps the numbers out of the request (hogwarts#643).
  if (LINE_CLOSED) return { kind: "refused", why: "WhatsApp is closed: no first message goes to a school that did not write to us", scope: "run" }
  try {
    const line = await getLine()
    const gate = checkSendGate({
      approval: m.approval,
      wave: m.wave,
      line,
      now,
      sentToday: countSentToday(loadAllLedgers(), "whatsapp", now, line.tz),
    })
    if (!gate.ok) return { kind: "refused", why: gate.why, scope: gate.scope }
    const { messageId } = await lineFetch<{ messageId: string }>("/api/sales/send", {
      method: "POST",
      body: JSON.stringify({
        companyId: m.companyId,
        wave: m.wave,
        variantId: m.variantId,
        touch: m.touch,
        to: m.to,
        text: m.text,
        bodyHash: m.bodyHash,
      }),
    })
    return { kind: "sent", messageId }
  } catch (e) {
    if (e instanceof LineRowRefused)
      return { kind: "refused", why: `the line refused this school: ${e.reason}`, scope: "row" }
    if (e instanceof LineRefused) return { kind: "refused", why: `the line refused: ${e.reason}`, scope: "run" }
    if (e instanceof LineDown) return { kind: "down", why: e.message }
    throw e
  }
}

/** Wait 3-7 minutes (the human pace between two sends), unless --no-jitter. */
export async function jitterPause(): Promise<void> {
  if (!jitterWanted()) return
  const ms = jitterMs()
  console.log(`    … pausing ${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}s before the next send`)
  await sleep(ms)
}
