/**
 * The Databayt email clock — one run, at most one email (hogwarts#688).
 *
 *   tsx scripts/funnel/business-clock.ts          decide, and do it
 *   tsx scripts/funnel/business-clock.ts --dry    decide and print
 *   ... --dry --show --at=<ISO>                   rehearse another hour, and read the email
 *   tsx scripts/funnel/business-clock.ts --clear  a person looked at the brake: go on
 *
 * clock.mjs runs it on the Mac before the school clock, under the same lease and
 * lock. The claim in kun is what stops a second email to one business. First
 * emails only: a follow-up is a person's until replies are proven to match.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { EMAIL_TZ } from "@/lib/funnel/email-clock"
import { BUSINESS_WAVE, businessStep, type QueueStatus } from "@/lib/funnel/email-queue"

import { markContacted, untouched } from "./databayt-crm"
import { kunApi } from "./kun-api"
import { argv, flag, loadEnv } from "./lib"
import { readConfig, readJson } from "./loop-config"
import { SALES_MAILBOX } from "./mailbox"
import { postCard } from "./notify"
import { changeBusiness, loadBusiness } from "./queue-store"
import { sendEmailTouch } from "./send"
import { sendOnce } from "./send-once"
import { readState, STATE_DIR } from "./store"

loadEnv()
const DRY = flag("dry")
const FROM = `Osman · Databayt <${SALES_MAILBOX}>`
const STATUS = join(process.env.HOME ?? "", ".claude/state/sales/databayt/email-clock.json")

const settle = (id: string, status: QueueStatus, note = "", sentAt: string | null = null) =>
  changeBusiness((q) => ({ ...q, rows: q.rows.map((r) => (r.id === id ? { ...r, status, note, sentAt: sentAt ?? r.sentAt } : r)) }))

async function main() {
  if (flag("clear")) {
    await changeBusiness((q) => ({ ...q, clearedAt: new Date().toISOString() }))
    console.log("the Databayt brake is cleared")
    return
  }
  // A rehearsal may pretend it is another hour; a real run never does.
  const at = DRY ? argv("at") : ""
  const now = at ? new Date(at) : new Date()
  const config = await readConfig("email", "databayt")
  const listed = await kunApi().listSends(new Date(now.getTime() - 48 * 3_600_000))
  const last = readState<{ last?: string }>("inbox-imap", {}).last
  const queue = loadBusiness()
  const step = businessStep({
    now,
    tz: EMAIL_TZ,
    config,
    paused:
      existsSync(join(STATE_DIR, ".paused")) ||
      (process.env.FUNNEL_SEND ?? "").toLowerCase() === "off" ||
      // Without the shared claims nothing stops a second email or counts the day.
      process.env.SALES_SHARED !== "1",
    inboxReadAt: at ? now.getTime() : last ? Date.parse(last) : null,
    sends: listed.ok ? listed.data : null,
    queue,
  })
  let why = step.do === "wait" ? step.why : ""
  let needsPerson = step.do === "wait" && !!step.needsPerson
  if (step.do === "send") {
    const r = queue.rows.find((x) => x.id === step.id)!
    if (DRY) {
      why = `would send ${r.id} · card ${(await untouched(r.id)) ? "free" : "taken"}`
      if (flag("show")) console.log(`From: ${FROM}\nTo: ${r.to}\nReply-To: ${SALES_MAILBOX}\nSubject: ${r.subject}\n\n${r.body}\n`)
    } else if (!(await untouched(r.id))) {
      await settle(r.id, "held", "somebody already wrote to this business, or its card is gone")
      why = "held one: its card has moved on"
    } else {
      const at = new Date().toISOString()
      try {
        const once = await sendOnce({ companyId: r.id, lane: "email", touch: 1, wave: BUSINESS_WAVE, variant: `biz@${r.approved.hash.slice(0, 12)}` }, () =>
          sendEmailTouch(r.to, r.subject, r.body, FROM, SALES_MAILBOX)
        )
        if (once.sent) {
          await settle(r.id, "sent", "", at)
          why = "sent one email"
          await markContacted(r.id, at).catch((e) => console.log(`  ! sent, but the card did not move: ${e instanceof Error ? e.message : e}`))
        } else if (once.why === "claimed") {
          await settle(r.id, "held", "an earlier run may have sent this one: check Sent before releasing it")
          why = "held one: it was claimed before"
        } else why = `not sent: ${once.why}`
      } catch (e) {
        // The brake reads this row: nothing more leaves until a person looks.
        await settle(r.id, "failed", "the mail server refused it", at)
        why = "the mail server refused an email"
        needsPerson = true
        console.log(`  ! ${e instanceof Error ? e.name : "error"}`)
      }
    }
  }
  console.log(`[${now.toISOString()}] ${DRY ? "(dry) " : ""}databayt ${step.do}: ${why}`)
  if (DRY) return
  const before = readJson<{ why: string; needsPerson: boolean }>(STATUS)
  mkdirSync(dirname(STATUS), { recursive: true })
  writeFileSync(STATUS, JSON.stringify({ at: now.toISOString(), do: step.do, why, needsPerson }, null, 2) + "\n")
  if (needsPerson && !(before?.needsPerson && before.why === why)) postCard(`Databayt emails need a person: ${why}.`, "Email queue")
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`business clock: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
)
