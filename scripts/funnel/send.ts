/**
 * The two transports a wave message can take, shared by tick.ts (touch 1) and
 * followups.ts (touch 2) so there is ONE path to a school.
 *
 *   email     SMTP through the sales@ mailbox (Namecheap Private Email), or
 *             Resend as the fallback. Always from sales@databayt.org, replies
 *             to a mailbox a person reads — sales@ itself by default.
 *   whatsapp  No direct send exists (the Evolution instance is down): the
 *             message rides `outreachMessage` on a stage flip that fires the
 *             "School shortlisted → outreach" workflow, which posts a card
 *             with a wa.me link; a PERSON sends it.
 */
import nodemailer from "nodemailer"

import type { TwentyClient } from "../crm/twenty-rest"
import { keychainPassword, MAIL_HOST, SALES_MAILBOX } from "./mailbox"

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
 * `--transport=smtp|resend` wins; with no flag, smtp when the sales@ Keychain
 * password is present, else resend. Pure: the password check is injected.
 */
export function chooseTransport(
  requested: string,
  hasPassword: boolean
): Transport {
  const r = requested.trim().toLowerCase()
  if (r === "smtp" || r === "resend") return r
  return hasPassword ? "smtp" : "resend"
}

export const transportFlag = (argvList: string[] = process.argv): string =>
  argvList.find((a) => a.startsWith("--transport="))?.split("=")[1] ?? ""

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
  try {
    const info = await transporter.sendMail({
      from,
      to,
      replyTo,
      subject,
      text,
    })
    return info.messageId ?? "?"
  } finally {
    transporter.close()
  }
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
