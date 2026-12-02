/**
 * The two transports a wave message can take, shared by tick.ts (touch 1) and
 * followups.ts (touch 2) so there is ONE path to a school.
 *
 *   email     Resend, from the databayt.org sender, replies to a mailbox a
 *             person reads.
 *   whatsapp  No direct send exists (the Evolution instance is down): the
 *             message rides `outreachMessage` on a stage flip that fires the
 *             "School shortlisted → outreach" workflow, which posts a card
 *             with a wa.me link; a PERSON sends it.
 */
import type { TwentyClient } from "../crm/twenty-rest"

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

/** A cold email that asks a question must not come from `noreply@`. */
export const fromFor = (lang: "ar" | "en", override = "") =>
  override ||
  (lang === "en"
    ? "Osman Abdout · Balqalam <contact@databayt.org>"
    : "عثمان عبدوت · بالقلم <contact@databayt.org>")

export async function sendEmailTouch(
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
