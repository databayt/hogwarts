/**
 * One thing a person did with a school, written to the ledger and to Twenty.
 * The Machine app calls this; its output is ONE JSON line, nothing else.
 *
 *   tsx scripts/funnel/log.ts --company=<id> --kind=<sent|replied|paid|note>
 *        [--by=<login>] [--note=<text>] [--amount=<SAR>] [--wave=<w>] [--touch=<n>] [--dry-run]
 *
 *   sent     the person sent a touch (the wa.me link, a drafted touch 3+):
 *            ledger `sent` event (starts the next follow-up gap), Twenty
 *            outreachStatus SENT + lastOutreachAt, stage → CONTACTED if it was
 *            still before that
 *   replied  stops the follow-up clock (ledger `replied`), stage → WARM if it
 *            was before WARM (stage ALONE first, outreachStatus REPLIED second
 *            — the WARM applier ignores a combined change as the workflow's echo)
 *   paid     ledger `paid`, stage → PAID. Optional --amount=<SAR>: recorded on
 *            the paid event (when the school is in a wave), appended to
 *            payments.json (so a school outside any wave still counts as
 *            collected), and stamped as paidAt on the school's earliest unpaid
 *            instalment when instalments.json lists it. metrics.ts takes the
 *            largest of those per school, so one payment is never counted twice.
 *   note     a Twenty Note linked to the company (the text lives only there;
 *            the ledger records that a note exists, never its words)
 *
 * --wave defaults to the school's latest wave ledger; none is fine (a warm
 * school outside any wave: Twenty only). --dry-run reads, writes nothing, and
 * prints the same line plus "dryRun":true. Text args are never printed or
 * stored anywhere but the Twenty note.
 *
 * Success: {"ok":true,"wave":"w2"|null,"event":"sent","stage":"<new>"|null}
 * Failure: {"ok":false,"error":"…"} and exit 1.
 */
import { touchTimes } from "@/lib/funnel/followup"
import type { EventKind, LedgerEvent, LedgerRow } from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { argv, emailOf, flag, loadEnv, toE164 } from "./lib"
import {
  addEvent,
  appendPayment,
  appendRows,
  findProposalWave,
  findWave,
  loadLedger,
  loadProposal,
  markInstalmentPaid,
  markRowSent,
} from "./store"

const KINDS = ["sent", "replied", "paid", "note"] as const
type Kind = (typeof KINDS)[number]
const BEFORE_WARM = new Set(["COLD", "PROSPECT", "SHORTLISTED", "CONTACTED"])
const BEFORE_CONTACTED = new Set(["COLD", "PROSPECT", "SHORTLISTED"])

const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o))

async function main() {
  loadEnv()
  const id = argv("company")
  const kind = argv("kind") as Kind
  const by = argv("by")
  const note = argv("note")
  const DRY = flag("dry-run")
  if (!id) throw new Error("--company=<id> is required")
  if (!KINDS.includes(kind))
    throw new Error(`--kind must be one of ${KINDS.join("|")}`)
  const touchArg = argv("touch")
  if (touchArg && !/^[1-9]\d*$/.test(touchArg))
    throw new Error("--touch must be a positive integer")
  const amountArg = argv("amount")
  if (amountArg && kind !== "paid") throw new Error("--amount only goes with --kind=paid")
  if (amountArg && !(Number(amountArg) > 0 && Number.isFinite(Number(amountArg))))
    throw new Error("--amount must be a positive number")
  const amount = amountArg ? Number(amountArg) : undefined
  if (kind === "note" && !note) throw new Error("--kind=note needs --note=<text>")

  // A wave sent by hand has a proposal before it has a ledger row: the first
  // "sent" writes the row. Only an approved wave can start that way.
  const wave =
    argv("wave") || findWave(id) || (kind === "sent" ? findProposalWave(id) : null)
  const proposal = wave ? loadProposal(wave) : null
  const proposed = proposal?.approved
    ? proposal.rows.find((r) => r.companyId === id)
    : undefined
  let row = wave ? loadLedger(wave).rows.find((r) => r.companyId === id) : undefined
  const starts = !row && kind === "sent" && !!proposed
  if (argv("wave") && !row && !starts)
    throw new Error(`company is not in wave ${wave}`)

  const t = twentyClient()
  const res = (await t.rest("GET", `companies/${id}`)) as {
    data?: {
      company?: {
        stage?: string
        name?: string
        country?: string
        schoolPhone?: string
        principalContact?: string
      }
    }
  }
  const co = res?.data?.company
  if (!co) throw new Error("company not found in Twenty")
  let fresh: LedgerRow | null = null
  if (starts && proposed)
    row = fresh = {
      companyId: id,
      name: co.name ?? "",
      lane: proposed.lane,
      seg: proposed.segment,
      to:
        (proposed.lane === "whatsapp"
          ? toE164(co.schoolPhone, co.country)
          : emailOf(co.principalContact)) ?? "",
      variant: proposed.variantId,
      at: new Date().toISOString(),
      status: "queued",
      events: [],
    }
  const stage = (co.stage ?? "").toUpperCase()

  // What the event is, and the stage it moves the school to (null = unchanged).
  let next: string | null = null
  let touch: number | undefined
  if (kind === "sent") {
    touch = touchArg
      ? Number(touchArg)
      : row
        ? Math.max(0, ...touchTimes(row).keys()) + 1
        : undefined
    if (BEFORE_CONTACTED.has(stage)) next = "CONTACTED"
  } else if (kind === "replied") {
    if (BEFORE_WARM.has(stage)) next = "WARM"
  } else if (kind === "paid") {
    if (stage !== "PAID") next = "PAID"
    // addEvent keeps ONE event per (kind, touch): number each paid event so a
    // second instalment is not dropped as a duplicate.
    if (amount && row) touch = row.events.filter((e) => e.kind === "paid").length + 1
  }

  if (!DRY) {
    const ev: LedgerEvent = {
      at: new Date().toISOString(),
      kind: kind as EventKind,
      ...(touch ? { touch } : {}),
      ...(by ? { by } : {}),
      ...(amount ? { amount } : {}),
    } as LedgerEvent
    if (wave && fresh) appendRows(wave, [fresh])
    if (wave && row && kind !== "note") addEvent(wave, id, ev)
    // The opener went out: the row now counts for its variant and for the ramp.
    if (wave && row && kind === "sent" && (touch ?? 1) === 1)
      markRowSent(wave, id, ev.at, proposed?.variantId)

    if (kind === "sent") {
      await t.rest("PATCH", `companies/${id}`, {
        outreachStatus: "SENT",
        lastOutreachAt: ev.at,
        ...(next ? { stage: next } : {}),
      })
      // Best effort — the live workspace may lack these columns.
      await t
        .rest("PATCH", `companies/${id}`, {
          lastTouchAt: ev.at,
          ...(touch ? { touchNumber: touch } : {}),
        })
        .catch(() => {})
    } else if (kind === "replied") {
      if (next)
        await t.rest("PATCH", `companies/${id}`, { stage: next })
      await t.rest("PATCH", `companies/${id}`, { outreachStatus: "REPLIED" })
    } else if (kind === "paid") {
      if (next) await t.rest("PATCH", `companies/${id}`, { stage: next })
      if (amount) {
        appendPayment({ companyId: id, amount, at: ev.at, ...(by ? { by } : {}) })
        markInstalmentPaid(id, ev.at)
      }
    } else {
      const n = (await t.rest("POST", "notes", {
        title: by ? `Note by ${by}` : "Note",
        bodyV2: { markdown: note },
      })) as { data?: { createNote?: { id: string } } }
      const noteId = n?.data?.createNote?.id
      if (!noteId) throw new Error("Twenty returned no note id")
      await t.rest("POST", "noteTargets", { noteId, targetCompanyId: id })
      if (wave && row) addEvent(wave, id, ev)
    }
  }
  out({
    ok: true,
    wave: wave && row ? wave : null,
    event: kind,
    stage: next,
    ...(DRY ? { dryRun: true } : {}),
  })
}

main().then(
  () => process.exit(0),
  (e) => {
    // Never echo argv (--note may hold a school's words): the message only.
    out({ ok: false, error: e instanceof Error ? e.message : "failed" })
    process.exit(1)
  }
)
