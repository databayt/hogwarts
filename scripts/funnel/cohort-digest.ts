/**
 * The cohort digest — what ten first touches said, for the person at the checkpoint.
 *
 *   pnpm crm:funnel-learn --cohort c1     → scripts/crm/.data/learn/cohort-c1.md
 *
 * Names, phones and reply texts live ONLY in that gitignored file; anything
 * meant for an issue goes through `issueSummary` (CRM ids and counts).
 * tick.ts calls this when the 10th send of a cohort completes.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  COHORT_ID,
  MAIL_COHORT_ID,
  digestCohort,
  issueSummary,
  type CohortDigest,
} from "@/lib/funnel/cohort"
import { MIN_SAMPLE, type LedgerRow } from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { loadAllLedgers, loadLedger, loadProposal } from "./store"

const pct = (x: number) => `${Math.round(x * 100)}%`

export async function writeCohortDigest(
  cohort: string,
  stages?: Map<string, string>
): Promise<{ path: string; digest: CohortDigest; issue: string }> {
  const ids = MAIL_COHORT_ID.test(cohort) ? MAIL_COHORT_ID : COHORT_ID
  if (!ids.test(cohort)) throw new Error(`--cohort ${cohort}: use c1, c2, … or m1, m2, …`)
  const ledger = loadLedger(cohort)
  const proposal = loadProposal(cohort)
  if (!ledger.rows.length && !proposal) throw new Error(`no cohort ${cohort}`)
  const scoreOf = new Map<string, number>()
  for (const r of proposal?.rows ?? [])
    if (r.score !== undefined) scoreOf.set(r.companyId, r.score)

  let stageOf = stages
  if (!stageOf) {
    try {
      stageOf = new Map(
        ((await twentyClient().all("companies")) as unknown as { id: string; stage?: string | null }[]).map(
          (c) => [c.id, c.stage ?? ""]
        )
      )
    } catch {
      stageOf = undefined // qualified then reads 0: say so below
    }
  }
  const allCohortRows = loadAllLedgers()
    .filter((l) => ids.test(l.wave))
    .flatMap((l) => l.rows)
  const d = digestCohort(cohort, ledger.rows, { scoreOf, stageOf, allCohortRows })

  const replies = ledger.rows.flatMap((r: LedgerRow) =>
    r.events
      .filter((e) => e.kind === "replied" || e.kind === "opted_out")
      .map(
        (e) =>
          `- **${r.name}** (${r.to}, ${r.seg}, \`${r.variant}\`, score ${scoreOf.get(r.companyId) ?? "?"}, ${e.kind}): ${e.note ?? "(no text)"}`
      )
  )
  const md = [
    `# Cohort ${cohort} digest`,
    "",
    `Local file: names, phones and replies. Never paste it into an issue; use the CRM-id summary at the end.`,
    "",
    `| drawn | sent | failed | delivered | read | replied | opted out | qualified | handoffs |`,
    `|---|---|---|---|---|---|---|---|---|`,
    `| ${d.drawn} | ${d.sent} | ${d.failed} | ${d.delivered} | ${d.read} | ${d.replied} | ${d.optedOut} | ${stageOf ? d.qualified : "n/a"} | ${d.handoffs} |`,
    "",
    "Handoffs count ledger notes that say a person took over; qualified is the Twenty stage DISCOVERY or beyond.",
    "",
    "### Score vs reply",
    `Fit score, mean: repliers ${d.scoreVsReply.repliedAvg ?? "n/a"} · silent ${d.scoreVsReply.silentAvg ?? "n/a"}.`,
    "",
    "### Cumulative, every cohort",
    d.cumulative
      ? `n=${d.cumulative.n}: delivered ${pct(d.cumulative.delivered)} · read ${pct(d.cumulative.read)} · replied ${pct(d.cumulative.replied)}`
      : `n<${MIN_SAMPLE}: a rate from fewer sends is noise, so none is shown.`,
    "",
    "### Replies, verbatim",
    ...(replies.length ? replies : ["(none yet)"]),
    "",
    "### Proposed changes for the next cohort",
    ...d.changes.map((c, i) => `${i + 1}. ${c}`),
    "",
    "### For an issue (CRM ids only)",
    "```",
    issueSummary(d, ledger.rows.map((r) => r.companyId)),
    "```",
  ].join("\n")

  const dir = join(process.cwd(), "scripts/crm/.data/learn")
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `cohort-${cohort}.md`)
  writeFileSync(path, md + "\n")
  return { path, digest: d, issue: issueSummary(d, ledger.rows.map((r) => r.companyId)) }
}
