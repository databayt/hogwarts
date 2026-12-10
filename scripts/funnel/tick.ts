/**
 * The roll — drain today's quota of reachable, unmessaged schools.
 *
 *   pnpm crm:funnel-tick                                       # dry: both lanes' plan
 *   pnpm crm:funnel-tick --lane=whatsapp --segment='sd-*' --limit=10 --apply
 *   pnpm crm:funnel-tick --lane=email --segment='gulf-*' --limit=10 \
 *        --reply-to=<real mailbox> --apply
 *
 * Flags: --lane=<whatsapp|email> --segment=<glob[,glob…] over "<rail>-<tier>">
 *        --limit=<N> --wave=<id> --reply-to=<addr> --from=<addr> --apply
 *        --id=<companyId>   TEST ONLY: target one company (a throwaway) and
 *                           nothing else — `--limit=1` on a segment takes the
 *                           first REAL school of a stable sort, so never test
 *                           the roll that way.
 *
 * WAVES (2026-09-28). --wave is REQUIRED on --apply: every send lands in
 * `scripts/crm/.data/waves/<wave>.json` (school, lane, variant, Resend id),
 * and the same facts are stamped on the company (outreachWave,
 * outreachVariant, outreachMessage). The message itself comes from
 * `scripts/funnel/templates/variants.json`, chosen per school by
 * `chooseVariant` (src/lib/funnel/waves.ts); the loop in loop.sh reads the
 * ledgers back (replies, bounces) and learn.ts turns them into the next
 * wave's proposal. The WhatsApp card prints `outreachMessage`, so the
 * variant reaches the human who sends it.
 *
 * POPULATION vs SCHEDULE: every reachable school is in the queue (377 at first
 * census); the ramp only sets drain speed — 10/day week 1 → 20 → 30 (a fresh
 * WhatsApp number and a fresh sender domain both warm up, and an unbounded
 * blast is how either gets burned). --limit is REQUIRED on --apply.
 *
 * WHAT EACH LANE ACTUALLY DOES
 *
 *   whatsapp  With `--transport=line` (or SALES_LINE=1) it sends through the sales
 *             line, gated (approved wave, hours, daily cap, jitter 3-7 min, `--no-jitter`
 *             for tests); a 503 falls back to the card below. Otherwise:
 *             Flips stage → SHORTLISTED and stops. The Twenty workflow
 *             ("School shortlisted → outreach") owns the rest: HTTP → Hermes →
 *             a Slack card with the opening message + wa.me link → a HUMAN
 *             sends and marks SENT. Refused unless that workflow has an ACTIVE
 *             version — flipping stages with no workflow just strands them.
 *             The same PATCH writes the E.164 this lane verified back onto
 *             `schoolPhone`: the workflow body and the Slack card read that
 *             field RAW (`wa.me/{{trigger.properties.after.schoolPhone}}`), so
 *             a number stored as "055941771" would have produced a card whose
 *             link dials nothing. Idempotent — the trigger only watches `stage`.
 *
 *   email     Sends touch-1 itself via Resend (databayt.org is the verified
 *             domain) and stamps stage=CONTACTED, outreachStatus=SENT,
 *             lastOutreachAt. Direct-send because the deployed workflow
 *             filters on schoolPhone, which email-only schools don't have.
 *             Touch 1 is TEMPLATED (openingMessage, reviewed at
 *             template-time), which is why it may send unattended — drafted
 *             touches (3+) never may. --reply-to is REQUIRED and must be a
 *             mailbox a person reads: stop-on-reply is the lane's hardest
 *             rule, and a reply that lands nowhere is a lead silently lost.
 *
 * Kill switch: FUNNEL_SEND=off in the environment refuses every --apply.
 * Idempotent: only stage COLD/PROSPECT + outreachStatus NOT_STARTED/absent
 * enter the queue, so a re-run cannot double-message anyone.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { stopReason } from "@/lib/funnel/followup"
import { checkApproval } from "@/lib/funnel/proposal"
import {
  chooseVariant,
  renderVariant,
  variantStats,
  videoUrlOf,
  type LedgerRow,
} from "@/lib/funnel/waves"

import { twentyClient, type TwentyClient } from "../crm/twenty-rest"
import { argv, DECK_URL, emailOf, flag, loadEnv, waLink } from "./lib"
import { defaultMailbox } from "./mailbox"
import { runFollowups } from "./followups"
import {
  buildApprovedQueue,
  buildQueue,
  globToRe,
  type Company,
  type QueueRow,
} from "./queue"
import {
  fromFor as fromForBase,
  jitterPause,
  lineWanted,
  resolveTransport,
  sendThroughLine,
  sendEmailTouch,
  WORKFLOW_NAME,
  workflowIsActive,
} from "./send"
import {
  appendRows,
  loadAllLedgers,
  loadHold,
  loadLedger,
  loadMedia,
  loadProposal,
  loadVariants,
  renderEnv,
} from "./store"

loadEnv()

const APPLY = flag("apply")
const LANE = argv("lane") // whatsapp | email | '' (dry shows both)
const SEGMENT = argv("segment")
const LIMIT = parseInt(argv("limit", "0"), 10) || 0
// The mailbox inbox.ts reads — from the central .env, never hardcoded (public repo).
const REPLY_TO = argv("reply-to", defaultMailbox())
const WAVE = argv("wave")
const ONLY_ID = argv("id")
// TEST: every message is rendered "to" this one number and NOTHING is written —
// no Twenty PATCH, no ledger, no Resend. A dry run you can read as the school.
const TEST_TO = argv("test")
// A cold email that asks a question must not come from `noreply@` — the
// address contradicts the ask, and a person's name out-replies a team name.
// The display name follows the variant's language; replies go to REPLY_TO
// (the inbox inbox.ts reads). databayt.org carries Resend DKIM, so the From
// stays aligned under its strict DMARC. `--from=` still overrides both.
const FROM_FLAG = argv("from")
const fromFor = (lang: "ar" | "en") => fromForBase(lang, FROM_FLAG)

async function main() {
  if (flag("followups")) return runFollowups()
  if (APPLY && (process.env.FUNNEL_SEND ?? "").toLowerCase() === "off")
    throw new Error("FUNNEL_SEND=off — the kill switch is on; nothing sends.")
  if ((APPLY || TEST_TO) && !LIMIT)
    throw new Error(
      "--apply needs --limit=<N>. The ramp is 10/day week 1 → 20 → 30; an unbounded send is how a number or a domain gets burned."
    )
  if ((APPLY || TEST_TO) && !LANE)
    throw new Error(
      "--apply needs --lane=whatsapp|email — one lane per deliberate act."
    )
  if ((APPLY || TEST_TO) && !WAVE)
    throw new Error(
      "--apply needs --wave=<id> (w1, w2, …). A send outside a wave is a send nobody can learn from."
    )
  if ((APPLY || TEST_TO) && !SEGMENT)
    throw new Error(
      "--apply needs --segment (e.g. --segment=sd-A or --segment=gulf-*). An unsegmented blast erases the reason this lane exists."
    )

  const t = twentyClient()
  console.log("Reading companies from Twenty …")
  const rows = (await t.all("companies")) as unknown as Company[]
  let queue = buildQueue(rows, loadHold())

  const segRe = SEGMENT ? globToRe(SEGMENT) : null
  if (segRe) queue = queue.filter((r) => segRe.test(r.seg))
  const variants = loadVariants()
  const stats = variantStats(loadAllLedgers())
  const media = loadMedia()
  const env = renderEnv(DECK_URL)
  // THE WAVE GATE. A wave's recipients and exact bodies are approved once
  // (`next-wave --approve`); with a proposal on disk the roll sends to ITS
  // recipients with ITS variants, never a fresh draw.
  const proposal = WAVE ? loadProposal(WAVE) : null
  if (proposal) {
    const ids = new Set(proposal.rows.map((x) => x.companyId))
    queue = queue.filter((r) => ids.has(r.id))
    if (proposal.approved) {
      // An approved wave's schools are owed their opener even when Twenty has
      // moved them past COLD (w1: CONTACTED/QUEUED, no card ever sent). A row
      // is "done" once the ledger holds its touch 1 or an answer.
      const done = new Set(
        loadLedger(WAVE)
          .rows.filter(
            (r) =>
              r.status === "sent" ||
              stopReason(r) !== null ||
              r.events.some((e) => e.kind === "touch" && e.touch === 1)
          )
          .map((r) => r.companyId)
      )
      const owed = buildApprovedQueue(rows, ids, done)
      const have = new Set(queue.map((r) => r.id))
      queue = [...queue, ...owed.filter((r) => !have.has(r.id))].filter(
        (r) => !done.has(r.id)
      )
      if (segRe) queue = queue.filter((r) => segRe.test(r.seg))
    }
  }
  if (ONLY_ID) {
    queue = queue.filter((r) => r.id === ONLY_ID)
    if (!queue.length)
      throw new Error(
        `--id=${ONLY_ID} is not in the queue (needs stage COLD/PROSPECT + NOT_STARTED, or to be a recipient of an approved --wave not yet touched; and a mobile or email in the segment).`
      )
  }
  const gate = (r: QueueRow) => checkApproval(proposal, r.id, variants, env)
  const pick = (r: QueueRow) => {
    const fixed = proposal?.rows.find((x) => x.companyId === r.id)?.variantId
    const v =
      variants.find((x) => x.id === fixed) ??
      chooseVariant(r.id, r.lane, variants, stats, r.lang)
    return {
      v,
      ...renderVariant(v, {
        school: r.name,
        deck: DECK_URL,
        video: videoUrlOf(v, media),
      }),
    }
  }
  let refused = 0
  const refuse = (r: QueueRow, why: string) => {
    refused++
    console.log(`    ✗ REFUSED [${r.seg}] ${r.name.slice(0, 48)} — ${why}`)
  }
  const laneQueue = (lane: string) => queue.filter((r) => r.lane === lane)

  console.log(`\n═══ Funnel tick — the roll ═══`)
  console.log(
    `  queue (reachable, unmessaged${SEGMENT ? `, segment ${SEGMENT}` : ""}): whatsapp ${laneQueue("whatsapp").length} · email ${laneQueue("email").length}`
  )
  const segTally = new Map<string, number>()
  for (const r of queue) segTally.set(r.seg, (segTally.get(r.seg) ?? 0) + 1)
  console.log(
    `  by segment: ${[...segTally.entries()]
      .sort()
      .map(([k, v]) => `${k} ${v}`)
      .join(" · ")}\n`
  )

  if (TEST_TO) {
    const batch = laneQueue(LANE).slice(0, LIMIT)
    if (!batch.length)
      throw new Error(`nothing in the ${LANE} lane for segment ${SEGMENT}.`)
    console.log(
      `  TEST MODE — ${batch.length} message(s) rendered to ${TEST_TO}; nothing is sent or written.`
    )
    for (const r of batch) {
      const m = pick(r)
      const g = gate(r)
      console.log(
        `    → ${TEST_TO}  [${r.seg}] ${m.v.id}  (${g.ok ? "approved" : `unapproved: ${g.why}`})`
      )
      console.log(`      ${waLink(TEST_TO, m.text).slice(0, 120)}…`)
    }
    return
  }

  if (!APPLY) {
    for (const lane of ["whatsapp", "email"] as const) {
      const batch = laneQueue(lane).slice(0, LIMIT || 10)
      console.log(
        `  ${lane} — next ${batch.length} (dry)${lane === "email" ? ` · transport ${resolveTransport()} · from ${fromFor("ar")} · replies → ${REPLY_TO}` : ""}:`
      )
      for (const r of batch)
        console.log(
          `    [${r.seg}] ${r.name.slice(0, 48)} → ${r.to}  (${pick(r).v.id}${WAVE ? (() => { const g = gate(r); return g.ok ? ", approved" : `, would REFUSE: ${g.why}` })() : ""})`
        )
      console.log("")
    }
    console.log(
      "  Dry run. To roll: --lane=<whatsapp|email> --segment=<glob> --limit=<N> --apply"
    )
    if (!(await workflowIsActive(t)))
      console.log(
        `  ⚠ workflow "${WORKFLOW_NAME}" has no ACTIVE version — the whatsapp lane will refuse --apply until it is deployed + activated over the API (sequence + verifier: scripts/crm/workflow-spec.ts).`
      )
    return
  }

  const batch = laneQueue(LANE).slice(0, LIMIT)
  if (!batch.length)
    throw new Error(
      `nothing in the ${LANE} lane for segment ${SEGMENT} — nothing sent.`
    )


  if (LANE === "whatsapp") {
    const useLine = lineWanted()
    let lineDown = false // a 503: the rest of the batch goes by card
    let stopped = false
    let cardChecked = false
    const needCard = async () => {
      if (cardChecked) return
      if (!(await workflowIsActive(t)))
        throw new Error(
          `workflow "${WORKFLOW_NAME}" has no ACTIVE version. Flipping stages now would strand ${batch.length} schools at SHORTLISTED with no Slack card and no message. Deploy + activate it over the API first (sequence + verifier: scripts/crm/workflow-spec.ts), then re-run.`
        )
      cardChecked = true
    }
    if (!useLine) await needCard()
    console.log(
      useLine
        ? `  Sending ${batch.length} touch-1 WhatsApp messages through the sales line (gated; card fallback on 503):`
        : `  Flipping ${batch.length} → SHORTLISTED (the workflow takes it from there):`
    )
    const done: string[] = []
    const rows: LedgerRow[] = []
    let lineSent = 0
    for (const r of batch) {
      const g = gate(r)
      if (!g.ok) {
        refuse(r, g.why)
        continue
      }
      const m = pick(r)
      if (useLine && !lineDown) {
        if (lineSent > 0) await jitterPause()
        const out = await sendThroughLine({
          wave: WAVE,
          companyId: r.id,
          variantId: m.v.id,
          touch: 1,
          to: r.to,
          text: m.text,
          bodyHash: proposal?.approved?.bodyHashes[m.v.id] ?? "",
          approval: g,
        })
        if (out.kind === "refused") {
          refuse(r, out.why)
          if (out.scope === "run") {
            stopped = true
            break
          }
          continue
        }
        if (out.kind === "sent") {
          await t.rest("PATCH", `companies/${r.id}`, {
            stage: "CONTACTED",
            outreachStatus: "SENT",
            lastOutreachAt: new Date().toISOString(),
            outreachWave: WAVE,
            outreachVariant: m.v.id,
            outreachMessage: m.text,
          })
          console.log(`    ✓ [${r.seg}] ${r.name.slice(0, 48)}  (${m.v.id}, line ${out.messageId})`)
          done.push(r.id)
          lineSent++
          const row = ledgerRow(r, m.v.id, "sent")
          rows.push({
            ...row,
            messageId: out.messageId,
            transport: "line",
            events: row.events.map((e) => ({ ...e, messageId: out.messageId, transport: "line" as const })),
          })
          continue
        }
        lineDown = true
        console.log(`    ! the line is down (${out.why}) — falling back to the wa.me card for the rest`)
      }
      await needCard()
      // `r.to` IS the verified E.164 mobile in this lane — write it back so the
      // card's wa.me link is built from a dialable number, not the raw import.
      // outreachMessage rides the same PATCH: the trigger fires on `stage`,
      // and the workflow's body reads `after.*`, so the card gets THIS text.
      // outreachStatus is stamped explicitly: the queue reads empty as
      // NOT_STARTED, but the workflow's trigger filter is `after.outreachStatus
      // IS NOT_STARTED` and an empty value fails it — wave w1 (2026-10-05)
      // flipped 10 schools that silently never got a card.
      await t.rest("PATCH", `companies/${r.id}`, {
        stage: "SHORTLISTED",
        outreachStatus: "NOT_STARTED",
        schoolPhone: r.to,
        outreachWave: WAVE,
        outreachVariant: m.v.id,
        outreachMessage: m.text,
      })
      console.log(`    ✓ [${r.seg}] ${r.name.slice(0, 48)}  (${m.v.id}, card)`)
      done.push(r.id)
      rows.push(ledgerRow(r, m.v.id, "queued"))
    }
    if (stopped) console.log("    ■ stopped: the rest of the batch waits (see the refusal above)")
    receipt(LANE, batch, done)
    if (rows.length) console.log(`  ledger → ${appendRows(WAVE, rows)}`)
  } else if (LANE === "email") {
    if (!REPLY_TO || !emailOf(REPLY_TO))
      throw new Error(
        "--reply-to=<real mailbox> is required for the email lane. Stop-on-reply is the hardest rule here — a reply must land where a person reads, or the lead is silently lost."
      )
    console.log(
      `  Sending ${batch.length} touch-1 emails (from ${fromFor("ar")} | ${fromFor("en")}, replies → ${REPLY_TO}):`
    )
    const done: string[] = []
    const rows: LedgerRow[] = []
    for (const r of batch) {
      const g = gate(r)
      if (!g.ok) {
        refuse(r, g.why)
        continue
      }
      const m = pick(r)
      try {
        const id = await sendEmailTouch(
          r.to,
          m.subject ?? "",
          m.text,
          fromFor(m.v.lang),
          REPLY_TO
        )
        await t.rest("PATCH", `companies/${r.id}`, {
          stage: "CONTACTED",
          outreachStatus: "SENT",
          lastOutreachAt: new Date().toISOString(),
          outreachWave: WAVE,
          outreachVariant: m.v.id,
          outreachMessage: m.text,
        })
        console.log(
          `    ✓ [${r.seg}] ${r.name.slice(0, 48)} → ${r.to}  (${m.v.id}, ${resolveTransport()} ${id})`
        )
        done.push(r.id)
        rows.push({
          ...ledgerRow(r, m.v.id, "sent"),
          // delivery.ts reads Resend by this id; an SMTP message-id is not one.
          ...(id.startsWith("<") ? {} : { resendId: id }),
        })
      } catch (e) {
        await t
          .rest("PATCH", `companies/${r.id}`, { outreachStatus: "FAILED" })
          .catch(() => {})
        console.log(
          `    ✗ [${r.seg}] ${r.name.slice(0, 48)} → ${r.to}  ${e instanceof Error ? e.message : e}`
        )
        rows.push(ledgerRow(r, m.v.id, "failed"))
      }
      await new Promise((r2) => setTimeout(r2, 600))
    }
    receipt(LANE, batch, done)
    console.log(`  ledger → ${appendRows(WAVE, rows)}`)
  } else {
    throw new Error(`unknown --lane=${LANE}`)
  }
  if (refused) {
    console.log(
      `\n  ${refused} row(s) REFUSED by the wave gate — see above. Approve with: pnpm crm:funnel-next-wave --approve ${WAVE} --by=<login>`
    )
    process.exitCode = 2
  }
  console.log(
    `\n  Re-measure: pnpm crm:funnel-gates  (the yield ledger diffs the artifact)\n`
  )
}

function ledgerRow(
  r: QueueRow,
  variant: string,
  status: LedgerRow["status"]
): LedgerRow {
  return {
    companyId: r.id,
    name: r.name,
    lane: r.lane,
    seg: r.seg,
    to: r.to,
    variant,
    at: new Date().toISOString(),
    status,
    // The opener is touch 1: the follow-up clock starts here.
    events: [{ at: new Date().toISOString(), kind: "touch", touch: 1 }],
  }
}

function receipt(lane: string, batch: QueueRow[], done: string[]) {
  const dir = join(process.cwd(), "scripts/crm/.data")
  mkdirSync(dir, { recursive: true })
  const out = join(
    dir,
    `funnel-tick-${new Date().toISOString().slice(0, 10)}-${lane}.json`
  )
  writeFileSync(
    out,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        lane,
        segment: SEGMENT,
        wave: WAVE,
        limit: LIMIT,
        attempted: batch.length,
        applied: done.length,
        ids: done,
      },
      null,
      2
    )
  )
  console.log(`  receipt → ${out}`)
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(String(e instanceof Error ? e.message : e))
    process.exit(1)
  }
)
