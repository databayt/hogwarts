/**
 * The follow-up pass — `tick --followups`, run by loop.sh every 30 minutes.
 *
 *   pnpm crm:funnel-tick --followups                  dry: the plan, nothing written
 *   pnpm crm:funnel-tick --followups --apply          send / draft / park what is due
 *   pnpm crm:funnel-tick --followups --test=<number>  render due touches "to" one number
 *   flags: --wave=<id> --lane=<whatsapp|email> --limit=<N> --reply-to=<addr>
 *
 * Policy D-20261202-sales-wave-yes. The pass walks every wave whose proposal is
 * APPROVED (one yes covers recipients + exact bodies, follow-ups included):
 *
 *   touch 2   template, sent through the same transports as touch 1 (email via
 *             Resend; WhatsApp via the workflow card a person sends), gated by
 *             `checkFollowUp` — a body edited after the yes is refused.
 *   touch 3+  never sent: a draft file for a person under
 *             scripts/crm/.data/drafts/<wave>/<companyId>-t<n>.md (gitignored)
 *             and a `draft` row on Today.
 *   dormant   after touch 4 + 7 days of silence: ledger `dormant` event and
 *             Twenty stage DORMANT; the school is proposable again after 90 days.
 *   replied   any reply — a ledger event, or Twenty already at WARM+ / REPLIED /
 *             OPTED_OUT (the WhatsApp reply is a person dragging the card) —
 *             stops that school's clock. A stopped row is never touched.
 *
 * Daily cap: --limit, else FUNNEL_DAILY_CAP (default 10 — the week-1 ramp),
 * counted against every touch the loop queued/sent today, openers included.
 * FUNNEL_SEND=off refuses --apply.
 */
import {
  nextAction,
  DORMANT_DAYS,
  whatsappClosed,
  type NextAction,
} from "@/lib/funnel/followup"
import { isHeldBy, overrideFor, withOverride } from "@/lib/funnel/email-queue"
import { checkFollowUp } from "@/lib/funnel/proposal"
import {
  followUpVariant,
  renderVariant,
  videoUrlOf,
  type LedgerRow,
} from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { argv, DECK_URL, flag, loadEnv, waLink } from "./lib"
import { defaultMailbox } from "./mailbox"
import {
  fromFor,
  jitterPause,
  lineWanted,
  resolveTransport,
  sendEmailTouch,
  sendThroughLine,
  workflowIsActive,
} from "./send"
import { loadOverrides } from "./queue-store"
import { sendOnce } from "./send-once"
import {
  addEvent,
  loadAllLedgers,
  loadMedia,
  loadProposal,
  loadVariants,
  renderEnv,
  writeDraft,
} from "./store"

const ANSWERED = new Set(["WARM", "DISCOVERY", "DEMO", "TRIAL", "PILOT", "PAID"])
const PARKABLE = new Set(["COLD", "PROSPECT", "SHORTLISTED", "CONTACTED"])

interface Co {
  id: string
  stage?: string | null
  outreachStatus?: string | null
  country?: string | null
}

export async function runFollowups(): Promise<void> {
  loadEnv()
  const APPLY = flag("apply")
  const TEST_TO = argv("test")
  const WAVE = argv("wave")
  const LANE = argv("lane")
  const REPLY_TO = argv("reply-to", defaultMailbox())
  const CAP =
    parseInt(argv("limit", ""), 10) ||
    parseInt(process.env.FUNNEL_DAILY_CAP ?? "", 10) ||
    10
  if (APPLY && (process.env.FUNNEL_SEND ?? "").toLowerCase() === "off")
    throw new Error("FUNNEL_SEND=off — the kill switch is on; nothing sends.")

  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const variants = loadVariants()
  const env = renderEnv(DECK_URL)
  const media = loadMedia()
  const t = twentyClient()
  const companies = new Map(
    ((await t.all("companies")) as unknown as Co[]).map((c) => [c.id, c])
  )

  const ledgers = loadAllLedgers().filter(
    (l) => !l.wave.startsWith("e2e") && (!WAVE || l.wave === WAVE)
  )
  const sentToday = loadAllLedgers()
    .flatMap((l) => l.rows)
    .flatMap((r) => r.events)
    .filter((e) => e.kind === "touch" && e.at.startsWith(today)).length
  let room = Math.max(0, CAP - sentToday)

  const tally: Record<string, number> = {}
  const bump = (k: string) => (tally[k] = (tally[k] ?? 0) + 1)
  const due: { wave: string; row: LedgerRow; act: NextAction & { kind: "touch" } }[] = []
  const lanePass = (r: LedgerRow) => !LANE || r.lane === LANE
  const waClosed = whatsappClosed(variants)
  let unapproved = 0
  const overrides = loadOverrides()

  console.log(
    `\n═══ Follow-ups ${APPLY ? "(APPLY)" : TEST_TO ? "(TEST)" : "(dry)"} — cap ${CAP}, sent today ${sentToday}, room ${room} ═══`
  )

  for (const l of ledgers) {
    const proposal = loadProposal(l.wave)
    if (!proposal?.approved) {
      if (l.rows.length) unapproved++
      continue
    }
    for (const row of l.rows) {
      if (!lanePass(row)) continue
      const co = companies.get(row.companyId)
      // Stop on reply: Twenty is the other place a reply shows (a person drags
      // the WhatsApp card to WARM). Record it so the stop survives.
      const stage = (co?.stage ?? "").toUpperCase()
      const status = (co?.outreachStatus ?? "").toUpperCase()
      const answered =
        ANSWERED.has(stage) || status === "REPLIED" || status === "OPTED_OUT"
      if (
        answered &&
        !row.events.some((e) => e.kind === "replied" || e.kind === "opted_out")
      ) {
        const kind = status === "OPTED_OUT" ? "opted_out" : "replied"
        if (APPLY && !TEST_TO)
          addEvent(l.wave, row.companyId, {
            at: now.toISOString(),
            kind,
            note: `twenty ${stage || status}`,
          })
        row.events.push({ at: now.toISOString(), kind })
      }
      if (stage === "LOST") {
        bump("stop:lost")
        continue
      }

      const act = nextAction(row, now)
      if (waClosed && row.lane === "whatsapp" && (act.kind === "touch" || act.kind === "draft")) {
        bump("waits:whatsapp-closed")
        continue
      }
      if (act.kind === "stop") bump(`stop:${act.reason}`)
      else bump(act.kind === "wait" ? "wait" : `${act.kind}:${act.n}`)

      if (act.kind === "stop" && act.reason === "dormant") {
        if (row.events.some((e) => e.kind === "dormant")) continue
        console.log(`  ⏾ DORMANT  [${l.wave}] ${row.companyId}  (${DORMANT_DAYS}d, then proposable again)`)
        if (!APPLY || TEST_TO) continue
        addEvent(l.wave, row.companyId, {
          at: now.toISOString(),
          kind: "dormant",
          note: "no reply after 4 touches",
        })
        if (PARKABLE.has(stage)) {
          await t
            .rest("PATCH", `companies/${row.companyId}`, { stage: "DORMANT" })
            .catch(() => {})
          // Best effort: the field may not exist on the live workspace.
          await t
            .rest("PATCH", `companies/${row.companyId}`, {
              nextActionAt: new Date(
                now.getTime() + DORMANT_DAYS * 86_400_000
              ).toISOString(),
            })
            .catch(() => {})
        }
      } else if (act.kind === "touch") {
        if (row.lane === "email" && isHeldBy(overrides, row.companyId, act.n)) bump("held-by-a-person")
        else due.push({ wave: l.wave, row, act })
      }
      else if (act.kind === "draft") {
        console.log(`  ✎ DRAFT ${act.n}  [${l.wave}] ${row.companyId} (${row.lane})`)
        if (!APPLY || TEST_TO) continue
        const proposalOk = followUpVariant(
          variants,
          row.lane,
          variants.find((v) => v.id === row.variant)?.lang ?? "ar",
          2
        )
        const body = proposalOk
          ? renderVariant(proposalOk, {
              school: row.name,
              country: co?.country,
              deck: DECK_URL,
              phone: env.phone,
              video: videoUrlOf(proposalOk, media),
            }).text
          : ""
        const file = writeDraft(
          l.wave,
          row.companyId,
          act.n,
          `<!-- touch ${act.n} · ${l.wave} · ${row.lane} · NOT SENT: a person rewrites this, sends it, then\n     pnpm exec tsx scripts/funnel/log.ts --company=${row.companyId} --kind=sent --touch=${act.n} --by=<login> -->\n\n${body}`
        )
        addEvent(l.wave, row.companyId, {
          at: now.toISOString(),
          kind: "draft",
          touch: act.n,
        })
        console.log(`    → ${file}`)
      }
    }
  }

  due.sort((a, b) => a.act.dueAt.localeCompare(b.act.dueAt))
  console.log(
    `  plan: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(" · ") || "nothing in an approved wave"}${unapproved ? ` · ${unapproved} unapproved wave(s) skipped` : ""}`
  )
  console.log(`  touch-2 due: ${due.length}${due.length > room && APPLY ? ` (cap lets ${room} through)` : ""}`)

  const useLine = lineWanted()
  let lineDown = false
  let lineSent = 0
  // The card needs its workflow; with the line it is only the 503 fallback, checked then.
  let waOk = APPLY && !useLine && due.some((d) => d.row.lane === "whatsapp") ? await workflowIsActive(t) : true
  let sent = 0
  let refused = 0
  for (const d of due) {
    const { row, wave, act } = d
    const prop = loadProposal(wave)
    const g = checkFollowUp(prop, row.companyId, act.n, variants, env)
    if (!g.ok) {
      // An old batch that never had this follow-up stays as it is: not a fault to report every run.
      // One that had an earlier version of it is a fault: a new text needs its yes carried over.
      const id = g.why.match(/^follow-up (\S+)@\d+ was never approved with /)?.[1]
      if (id && !prop?.followUps?.some((f) => f.id.split("@")[0] === id)) {
        console.log(`    · held [${wave}] ${row.companyId} — ${g.why}`)
        continue
      }
      refused++
      console.log(`    ✗ REFUSED [${wave}] ${row.companyId} — ${g.why}`)
      continue
    }
    const approved = renderVariant(g.variant, {
      school: row.name,
      country: companies.get(row.companyId)?.country,
      deck: DECK_URL,
      phone: env.phone,
      video: videoUrlOf(g.variant, media),
    })
    const m = row.lane === "email" ? withOverride(approved, overrideFor(overrides, row.companyId, act.n)) : approved
    if (TEST_TO) {
      console.log(`    → ${TEST_TO} [${wave}] ${g.variant.id} (approved) ${waLink(TEST_TO, m.text).slice(0, 100)}…`)
      continue
    }
    if (!APPLY) {
      console.log(`    · would send [${wave}] ${row.companyId} ${g.variant.id} (${row.lane}, due ${act.dueAt.slice(0, 10)})${m === approved ? "" : " · a person's words"}`)
      continue
    }
    if (sent >= room) {
      console.log(`    … cap reached — the rest waits for tomorrow`)
      break
    }
    let lineMsg: string | undefined
    try {
      if (row.lane === "email") {
        if (!REPLY_TO) throw new Error("--reply-to / FUNNEL_MAILBOX missing")
        // A ledger from the other computer whose school left the CRM has no address.
        if (!row.to) continue
        const once = await sendOnce(
          { companyId: row.companyId, lane: "email", touch: act.n, wave, variant: g.variant.id },
          () => sendEmailTouch(row.to, m.subject ?? "", m.text, fromFor(g.variant.lang), REPLY_TO)
        )
        if (!once.sent) {
          // Not "✗ [": the email clock reads that as the mail server's refusal.
          console.log(`    · not sent [${wave}] ${row.companyId}: ${once.why}`)
          continue
        }
        if (once.warning) console.log(`    ! ${once.warning}`)
        const id = once.value
        await t.rest("PATCH", `companies/${row.companyId}`, {
          outreachStatus: "SENT",
          lastOutreachAt: now.toISOString(),
        })
        console.log(`    ✓ [${wave}] ${row.companyId} ${g.variant.id} (${resolveTransport()} ${id})`)
      } else {
        let via: { messageId: string } | null = null
        if (useLine && !lineDown) {
          if (lineSent > 0) await jitterPause()
          const out = await sendThroughLine({
            wave,
            companyId: row.companyId,
            variantId: g.variant.id,
            touch: act.n,
            to: row.to,
            text: m.text,
            bodyHash: prop?.approved?.bodyHashes[g.variant.id] ?? "",
            approval: { ok: true },
          })
          if (out.kind === "refused") {
            console.log(`    ✗ REFUSED [${wave}] ${row.companyId} — ${out.why}`)
            if (out.scope === "run") break
            continue
          }
          if (out.kind === "sent") {
            via = out
            lineSent++
          } else {
            lineDown = true
            console.log(`    ! the line is down (${out.why}) — falling back to the wa.me card`)
            waOk = await workflowIsActive(t)
          }
        }
        if (via) {
          await t.rest("PATCH", `companies/${row.companyId}`, {
            outreachStatus: "SENT",
            lastOutreachAt: now.toISOString(),
          })
          console.log(`    ✓ [${wave}] ${row.companyId} ${g.variant.id} (line ${via.messageId})`)
          lineMsg = via.messageId
        } else {
          if (!waOk) throw new Error(`workflow "School shortlisted → outreach" has no ACTIVE version`)
          await t.rest("PATCH", `companies/${row.companyId}`, {
            stage: "SHORTLISTED",
            outreachStatus: "NOT_STARTED",
            outreachMessage: m.text,
          })
          console.log(`    ✓ [${wave}] ${row.companyId} ${g.variant.id} (card queued)`)
        }
      }
      addEvent(wave, row.companyId, {
        at: new Date().toISOString(),
        kind: "touch",
        touch: act.n,
        ...(lineMsg ? { messageId: lineMsg, transport: "line" as const } : {}),
      })
      // Best effort — the live workspace may lack these columns.
      await t
        .rest("PATCH", `companies/${row.companyId}`, {
          lastTouchAt: now.toISOString(),
          touchNumber: act.n,
        })
        .catch(() => {})
      sent++
    } catch (e) {
      console.log(`    ✗ [${wave}] ${row.companyId} ${e instanceof Error ? e.message : e}`)
    }
    await new Promise((r) => setTimeout(r, 600))
  }
  console.log(
    `  ${APPLY ? `sent ${sent}` : "nothing sent"}${refused ? ` · ${refused} refused by the wave gate` : ""}\n`
  )
  if (refused) process.exitCode = 2
}
