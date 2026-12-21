/**
 * The weekly learn — what the waves say, and what to try next.
 *
 *   pnpm crm:funnel-learn               report → scripts/crm/.data/learn/<date>.md
 *   pnpm crm:funnel-learn --propose     + one `claude -p` session writes ≤2 NEW
 *                                         variants (inactive) — only once a lane
 *                                         has MIN_SAMPLE sends
 *   pnpm crm:funnel-learn --cohort c1   the rolling-queue checkpoint digest → .data/learn/cohort-c1.md
 *   pnpm crm:funnel-learn --post        + summary card to #hogwarts-funnel
 *
 * The /bench shape with a human at the end: hypothesis → variant → measure →
 * Abdout adopts (`pnpm crm:funnel-variant activate <id>`). Nothing here sends,
 * activates a variant or edits an existing one. Zero API spend: the proposal
 * runs on the Max pool through `claude -p`, one session per week.
 *
 * The report holds reply texts, so it lives under the gitignored .data/ —
 * this repo is public.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  MIN_SAMPLE,
  replyRate,
  type LedgerRow,
  type VariantStats,
  type WaveLedger,
} from "@/lib/funnel/waves"

import { writeCohortDigest } from "./cohort-digest"
import { argv, flag, loadEnv } from "./lib"
import { postCard } from "./notify"
import { loadAllLedgers, loadVariants, VARIANTS_FILE } from "./store"

const PROPOSE = flag("propose")
const POST = flag("post")
const INCLUDE_TESTS = flag("include-tests")

const blank = (): VariantStats => ({
  sent: 0,
  delivered: 0,
  bounced: 0,
  replied: 0,
  optedOut: 0,
})

function group(
  rows: LedgerRow[],
  keyOf: (r: LedgerRow) => string
): [string, VariantStats][] {
  const m = new Map<string, VariantStats>()
  for (const r of rows) {
    // Only a message that left counts: a queued row is a plan, not a send.
    if (r.status !== "sent") continue
    const k = keyOf(r)
    const s = m.get(k) ?? blank()
    s.sent++
    const has = (kind: string) => r.events.some((e) => e.kind === kind)
    if (has("delivered")) s.delivered++
    if (has("bounced")) s.bounced++
    if (has("replied")) s.replied++
    if (has("opted_out")) s.optedOut++
    m.set(k, s)
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
}

const table = (title: string, rows: [string, VariantStats][]) =>
  [
    `### ${title}`,
    "| key | sent | delivered | bounced | replied | opted out | reply rate |",
    "|---|---|---|---|---|---|---|",
    ...rows.map(
      ([k, s]) =>
        `| ${k} | ${s.sent} | ${s.delivered} | ${s.bounced} | ${s.replied} | ${s.optedOut} | ${s.sent - s.bounced >= MIN_SAMPLE ? `${Math.round(replyRate(s) * 100)}%` : `n<${MIN_SAMPLE}`} |`
    ),
  ].join("\n")

function medianHoursToReply(rows: LedgerRow[]): string {
  const hs = rows
    .map((r) => {
      const e = r.events.find((x) => x.kind === "replied")
      return e
        ? (new Date(e.at).getTime() - new Date(r.at).getTime()) / 3.6e6
        : null
    })
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b)
  return hs.length ? `${Math.round(hs[Math.floor(hs.length / 2)])}h` : "—"
}

/** The funnel's weakest step, from `pnpm crm:funnel-metrics` — ids and numbers only. */
function diagnosis(): string[] {
  const f = join(process.cwd(), "scripts/crm/.data/sales-metrics.json")
  if (!existsSync(f))
    return ["_No sales-metrics.json yet — run `pnpm crm:funnel-metrics`._"]
  const m = JSON.parse(readFileSync(f, "utf8")) as {
    asOf: string
    cash: { pipelineSAR: number; probSource: string }
    bottlenecks: {
      stage: string
      conv: { rate: number; lo: number; hi: number; n: number }
      prior: number
      score: number
      lever_en: string
      action: string
    }[]
  }
  const b = m.bottlenecks.filter((x) => x.score > 0)
  if (!b.length)
    return [`_Metrics as of ${m.asOf}: no step is below its prior (or nothing has been sent)._`]
  const pct = (x: number) => `${Math.round(x * 100)}%`
  return [
    `Metrics as of ${m.asOf} · pipeline ${m.cash.pipelineSAR} SAR (${m.cash.probSource} probabilities).`,
    "",
    ...b.slice(0, 3).map(
      (x, i) =>
        `${i + 1}. **→ ${x.stage}**: ${pct(x.conv.rate)} of ${x.conv.n} (95% ${pct(x.conv.lo)}–${pct(x.conv.hi)}) vs prior ${pct(x.prior)} — ${x.lever_en}. Do: \`${x.action}\``
    ),
  ]
}

function main() {
  const date = new Date().toISOString().slice(0, 10)
  const ledgers: WaveLedger[] = loadAllLedgers().filter(
    (l) => INCLUDE_TESTS || !l.wave.startsWith("e2e")
  )
  const rows = ledgers.flatMap((l) =>
    l.rows.map((r) => ({ ...r, wave: l.wave }))
  )
  const variants = loadVariants()
  const langOf = (id: string) => variants.find((v) => v.id === id)?.lang ?? "?"
  const live = rows.filter((r) => r.status === "sent")
  const byLane = group(rows, (r) => r.lane)
  const laneSends = new Map(byLane.map(([k, s]) => [k, s.sent]))

  const replies = rows.flatMap((r) =>
    r.events
      .filter((e) => e.kind === "replied" || e.kind === "opted_out")
      .map(
        (e) =>
          `- **${r.name}** (${r.wave}, ${r.lane}, ${r.seg}, \`${r.variant}\`, ${e.kind}): ${e.note ?? "(no text — a WhatsApp reply dragged to WARM by hand)"}`
      )
  )

  const md = [
    `# Funnel learn — ${date}`,
    "",
    `Waves: ${ledgers.map((l) => `${l.wave} (${l.rows.length})`).join(" · ") || "none"} · messages out ${live.length} · replies ${live.filter((r) => r.events.some((e) => e.kind === "replied")).length} · median time to reply ${medianHoursToReply(live)}.`,
    live.length === 0
      ? "\n**Nothing has been sent yet — there is nothing to learn from. The bottleneck is sending.**"
      : "",
    "",
    `A rate is shown only at ≥${MIN_SAMPLE} reachable sends; below that it is noise and printed as n<${MIN_SAMPLE}. WhatsApp replies count only once a human drags the school to WARM (the reader cannot see a phone).`,
    "",
    table(
      "By variant",
      group(rows, (r) => r.variant)
    ),
    "",
    table("By lane", byLane),
    "",
    table(
      "By segment (rail-tier)",
      group(rows, (r) => r.seg)
    ),
    "",
    table(
      "By language",
      group(rows, (r) => langOf(r.variant))
    ),
    "",
    table(
      "By wave",
      group(rows, (r) => (r as LedgerRow & { wave: string }).wave)
    ),
    "",
    "### Bottleneck diagnosis",
    ...diagnosis(),
    "",
    "### Replies, verbatim",
    ...(replies.length ? replies : ["(none yet)"]),
  ].join("\n")

  const dir = join(process.cwd(), "scripts/crm/.data/learn")
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `${date}.md`)
  writeFileSync(out, md + "\n")
  console.log(md)
  console.log(`\nreport → ${out}`)

  const ready = [...laneSends.entries()].filter(([, n]) => n >= MIN_SAMPLE)
  if (PROPOSE && !ready.length)
    console.log(
      `\n--propose skipped: no lane has ${MIN_SAMPLE} sends yet (${[...laneSends.entries()].map(([k, n]) => `${k} ${n}`).join(", ") || "none"}). A proposal from less is a guess.`
    )
  if (PROPOSE && ready.length) {
    // The next free id per lane-lang prefix, named in the prompt: on 2026-12-02 a
    // run copied the prompt's example (wa-ar@2) and shadowed the live opener.
    const nextIds = [...new Set(variants.map((v) => v.id.split("@")[0]))]
      .map((p) => {
        const n = Math.max(
          0,
          ...variants
            .filter((v) => v.id.split("@")[0] === p)
            .map((v) => Number(v.id.split("@")[1]) || 0)
        )
        return `${p}@${n + 1}`
      })
      .join(", ")
    const before = readFileSync(VARIANTS_FILE, "utf8")
    const prompt = `You improve the opening message a school-software company (Databayt, product «بالقلم» Balqalam) sends to schools. Read:
- ${out} (outcomes by variant, lane, segment, language, wave, and every reply verbatim)
- ${VARIANTS_FILE} (every variant, its hypothesis, which are active)

Propose AT MOST 2 new variants, only for lanes with ${MIN_SAMPLE}+ sends (${ready.map(([k]) => k).join(", ")}), each aimed at one specific finding in the report. Rules:
1. Append each to the "variants" array of ${VARIANTS_FILE} with "active": false, "parent": <the variant it changes>, "createdAt": "${date}", a NEW id — the next free ids are: ${nextIds} (take the next free number after these for a second variant in the same prefix; NEVER reuse an existing id), and "hypothesis": one sentence naming the number that motivates it and what should improve. Never edit or delete an existing entry.
2. Keep the {school} placeholder; email variants keep {deck}, a subject, and the one-word opt-out line (Arabic «إيقاف» / English "stop") — it is a legal courtesy, not copy to optimise away.
3. Truth only: the product does admissions and enrolment, fees/invoices/payroll, parent communication, attendance, grades, and a school website; the offer is a free ONE-month trial with no commitment (D-20261221; 24 SAR/student/year from the first student, no minimum). Never invent a feature, price, customer, number, deadline or scarcity. Arabic is written natively, not translated.
4. One ask per message, and a small one. No sales theatre.
5. Then append a "## Proposals" section to ${out}: each new id, what it changes, why (cite the numbers), and "adopt with: pnpm crm:funnel-variant activate <id>".
If the numbers do not support a change, write nothing to the registry and say so in the Proposals section.`
    // kun's ledger wrapper when installed: tokens + cost per run in ~/.claude/logs/runs.jsonl
    const wrapper = `${process.env.HOME}/.claude/bin/kun-claude.sh`
    const res = spawnSync(
      existsSync(wrapper) ? wrapper : "claude",
      [
        "-p",
        prompt,
        "--allowedTools",
        "Read",
        "Edit",
        "Write",
        "--max-turns",
        "30",
      ],
      {
        encoding: "utf8",
        timeout: 20 * 60_000,
        // names the run in kun's ledger (and selects its lean mode: no MCP, no skill listing)
        env: { ...process.env, KUN_JOB: process.env.KUN_JOB ?? "funnel:learn" },
      }
    )
    // Guard: a proposal may only ADD inactive entries with new ids. Anything
    // else (a reused id, an edited or activated entry) is rolled back whole.
    try {
      const after = JSON.parse(readFileSync(VARIANTS_FILE, "utf8")) as {
        variants: { id: string; active: boolean }[]
      }
      const old = JSON.parse(before) as { variants: { id: string }[] }
      const ids = after.variants.map((v) => v.id)
      const dup = ids.some((id, i) => ids.indexOf(id) !== i)
      const added = after.variants.slice(old.variants.length)
      const kept = JSON.stringify(after.variants.slice(0, old.variants.length)) === JSON.stringify(old.variants)
      if (dup || !kept || added.some((v) => v.active)) {
        writeFileSync(VARIANTS_FILE, before)
        console.log("\nproposal REJECTED and rolled back: it reused an id, changed an existing entry, or activated one")
      }
    } catch {
      writeFileSync(VARIANTS_FILE, before)
      console.log("\nproposal REJECTED and rolled back: variants.json no longer parses")
    }
    console.log(
      res.status === 0
        ? "\nproposals written (inactive) — see the report and `pnpm crm:funnel-variant`"
        : `\nclaude -p exited ${res.status}: ${(res.stderr || "").slice(0, 300)}`
    )
  }

  if (POST) {
    const lines = group(rows, (r) => r.variant).map(
      ([k, s]) =>
        `• \`${k}\` sent ${s.sent} · replied ${s.replied} · bounced ${s.bounced}`
    )
    const proposed = loadVariants().filter(
      (v) => !v.active && v.createdAt === date
    )
    postCard(
      `📊 *Weekly funnel learn — ${date}*\n${lines.join("\n") || "Nothing sent yet."}\n${proposed.length ? `\n*New proposals (inactive):* ${proposed.map((v) => `\`${v.id}\` — ${v.hypothesis}`).join("\n")}\nAdopt: \`pnpm crm:funnel-variant activate <id>\`` : ""}\nNext wave plan: \`pnpm crm:funnel-next-wave\``,
      "Funnel · weekly learn"
    )
  }
}

const COHORT = argv("cohort") || (() => {
  const i = process.argv.indexOf("--cohort")
  return i >= 0 ? (process.argv[i + 1] ?? "") : ""
})()
if (COHORT) {
  loadEnv()
  writeCohortDigest(COHORT).then(
    (r) => {
      console.log(r.issue)
      console.log(`\ncohort digest → ${r.path}`)
      process.exit(0)
    },
    (e) => {
      console.error(e instanceof Error ? e.message : e)
      process.exit(1)
    }
  )
} else main()
