/**
 * The files the wave loop reads and writes — one place, so there is one
 * author per format.
 *
 *   scripts/funnel/templates/variants.json   the variant registry (tracked:
 *                                            it holds only our own copy)
 *   scripts/crm/.data/waves/<wave>.json      one ledger per wave (GITIGNORED:
 *                                            school contacts + reply texts,
 *                                            and this repo is public)
 *   scripts/crm/.data/funnel-loop/           loop state (last inbox read, …)
 *   scripts/crm/.data/instalments.json       per-school payment schedule (GITIGNORED,
 *                                            hand-entered once a price is decided)
 *   scripts/crm/.data/payments.json          banked payments from `log --kind=paid
 *                                            --amount` (GITIGNORED)
 *
 * instalments.json shape (example only — no real data is committed):
 *   { "schools": [ { "companyId": "<twenty uuid>", "currency": "SAR",
 *       "instalments": [ { "due": "2027-01-31", "amount": 1500, "paidAt": null } ] } ] }
 * A missing or broken file reads as "no instalments" — never a crash.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

import type {
  Instalment,
  Payment,
  SchoolInstalments,
} from "@/lib/funnel/metrics"
import type { Policy } from "@/lib/funnel/cohort"
import type { Proposal, RenderEnv } from "@/lib/funnel/proposal"
import type {
  Lane,
  LedgerEvent,
  LedgerRow,
  Variant,
  VideoAsset,
  WaveLedger,
} from "@/lib/funnel/waves"

const ROOT = process.cwd()
export const VARIANTS_FILE = join(
  ROOT,
  "scripts/funnel/templates/variants.json"
)
export const WAVES_DIR = join(ROOT, "scripts/crm/.data/waves")
export const HOLD_FILE = join(ROOT, "scripts/crm/.data/hold.json")
export const STATE_DIR = join(ROOT, "scripts/crm/.data/funnel-loop")

/** Names of chains already in talks: `["…"]`, gitignored (this repo is public). Missing = none; broken = an error, or they would be messaged. */
export function loadHold(): string[] {
  if (!existsSync(HOLD_FILE)) return []
  const v: unknown = JSON.parse(readFileSync(HOLD_FILE, "utf8"))
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
    throw new Error("hold.json must be a list of names")
  return v
}

/**
 * Company ids a person (or a session that read each row) checked as Sudanese
 * schools: the only ones the email clock writes to by itself. The Facebook
 * sweep stamps country=SD on whatever it finds (an aid agency, schools in
 * Pakistan and Jordan), so the CRM's country is no proof. Gitignored.
 * Missing = nobody checked = nothing sends.
 */
export const CHECKED_FILE = join(ROOT, "scripts/crm/.data/email-checked.json")

export function loadChecked(): Set<string> {
  if (!existsSync(CHECKED_FILE)) return new Set()
  const v: unknown = JSON.parse(readFileSync(CHECKED_FILE, "utf8"))
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
    throw new Error("email-checked.json must be a list of company ids")
  return new Set(v)
}

export function loadVariants(): Variant[] {
  const all = (
    JSON.parse(readFileSync(VARIANTS_FILE, "utf8")) as { variants: Variant[] }
  ).variants
  // An id names ONE body. If the file carries a duplicate (a learner append
  // that reused an id), the ACTIVE entry is the one the proposals hashed.
  const byId = new Map<string, Variant>()
  for (const v of all) {
    const old = byId.get(v.id)
    if (!old || (v.active && !old.active)) byId.set(v.id, v)
  }
  if (byId.size !== all.length)
    console.error(
      `  ! variants.json has duplicate ids (${all.length - byId.size}) — the active entry wins; fix the file`
    )
  return [...byId.values()]
}

export function loadMedia(): { video?: VideoAsset } {
  return (
    (JSON.parse(readFileSync(VARIANTS_FILE, "utf8")) as {
      media?: { video?: VideoAsset }
    }).media ?? {}
  )
}

/** What a rendered body depends on besides the school's name. */
export function renderEnv(deck: string): RenderEnv {
  return { media: loadMedia(), deck, phone: loadPolicy("email")?.signPhone }
}

export function proposalFile(wave: string): string {
  return waveFile(wave).replace(/\.json$/, ".proposal.json")
}

export function loadProposal(wave: string): Proposal | null {
  const f = proposalFile(wave)
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Proposal) : null
}

export function saveProposal(p: Proposal): string {
  mkdirSync(WAVES_DIR, { recursive: true })
  const f = proposalFile(p.wave)
  writeFileSync(f, JSON.stringify(p, null, 2) + "\n")
  return f
}

export function saveVariants(variants: Variant[]): void {
  const doc = JSON.parse(readFileSync(VARIANTS_FILE, "utf8")) as Record<
    string,
    unknown
  >
  writeFileSync(
    VARIANTS_FILE,
    JSON.stringify({ ...doc, variants }, null, 2) + "\n"
  )
}

const waveFile = (wave: string) => {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(wave))
    throw new Error(`bad wave id "${wave}" — use e.g. w1, w2, e2e-0928`)
  return join(WAVES_DIR, `${wave}.json`)
}

export function loadLedger(wave: string): WaveLedger {
  const f = waveFile(wave)
  if (!existsSync(f))
    return { wave, createdAt: new Date().toISOString(), rows: [] }
  return JSON.parse(readFileSync(f, "utf8")) as WaveLedger
}

export function saveLedger(l: WaveLedger): string {
  mkdirSync(WAVES_DIR, { recursive: true })
  const f = waveFile(l.wave)
  writeFileSync(f, JSON.stringify(l, null, 2) + "\n")
  return f
}

export function loadAllLedgers(): WaveLedger[] {
  if (!existsSync(WAVES_DIR)) return []
  return readdirSync(WAVES_DIR)
    .filter(
      (f) =>
        f.endsWith(".json") && !f.endsWith(".proposal.json") && !/^policy(-email)?\.json$/.test(f)
    )
    .map((f) => JSON.parse(readFileSync(join(WAVES_DIR, f), "utf8")))
}

/** The standing rolling-queue approval (ids + hashes only). Missing = none. */
export const policyFile = (lane: Lane = "whatsapp") =>
  join(WAVES_DIR, lane === "email" ? "policy-email.json" : "policy.json")

export function loadPolicy(lane: Lane = "whatsapp"): Policy | null {
  const f = policyFile(lane)
  return existsSync(f)
    ? (JSON.parse(readFileSync(f, "utf8")) as Policy)
    : null
}

export function savePolicy(p: Policy): string {
  mkdirSync(WAVES_DIR, { recursive: true })
  const f = policyFile(p.lane)
  writeFileSync(f, JSON.stringify(p, null, 2) + "\n")
  return f
}

/** Add rows to a wave, replacing any earlier row for the same school. */
export function appendRows(wave: string, rows: LedgerRow[]): string {
  const l = loadLedger(wave)
  const ids = new Set(rows.map((r) => r.companyId))
  l.rows = [...l.rows.filter((r) => !ids.has(r.companyId)), ...rows]
  return saveLedger(l)
}

/** Record an outcome once — the same (kind) is never stamped twice on a row. */
export function addEvent(
  wave: string,
  companyId: string,
  ev: LedgerEvent
): boolean {
  const l = loadLedger(wave)
  const row = l.rows.find((r) => r.companyId === companyId)
  // Once per (kind, touch): a second `replied` is noise, a second touch-2 is a
  // double send. (`note` may repeat — each is its own entry.)
  if (
    !row ||
    (ev.kind !== "note" &&
      row.events.some((e) => e.kind === ev.kind && e.touch === ev.touch))
  )
    return false
  row.events.push(ev)
  saveLedger(l)
  return true
}

/** The opener of a queued row went out by hand: when, and with which approved text. */
export function markRowSent(
  wave: string,
  companyId: string,
  at: string,
  variant?: string
): void {
  const l = loadLedger(wave)
  const row = l.rows.find((r) => r.companyId === companyId)
  if (!row || row.status !== "queued") return
  row.status = "sent"
  row.at = at
  if (variant) row.variant = variant
  saveLedger(l)
}

/** Every wave proposal, oldest first. */
export function loadProposals(): Proposal[] {
  if (!existsSync(WAVES_DIR)) return []
  return readdirSync(WAVES_DIR)
    .filter((f) => f.endsWith(".proposal.json"))
    .map((f) => JSON.parse(readFileSync(join(WAVES_DIR, f), "utf8")) as Proposal)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function readState<T>(name: string, fallback: T): T {
  const f = join(STATE_DIR, `${name}.json`)
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : fallback
}

export function writeState(name: string, value: unknown): void {
  mkdirSync(STATE_DIR, { recursive: true })
  writeFileSync(join(STATE_DIR, `${name}.json`), JSON.stringify(value, null, 2))
}

/** The wave a school is in: the latest ledger holding a row for it, or null. */
export function findWave(companyId: string): string | null {
  const hits = loadAllLedgers()
    .filter((l) => l.rows.some((r) => r.companyId === companyId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return hits.length ? hits[hits.length - 1].wave : null
}

/** Touch-3+ drafts for a person — gitignored with the rest of .data/. */
export const DRAFTS_DIR = join(ROOT, "scripts/crm/.data/drafts")

export function writeDraft(
  wave: string,
  companyId: string,
  n: number,
  text: string
): string {
  const dir = join(DRAFTS_DIR, wave)
  mkdirSync(dir, { recursive: true })
  const f = join(dir, `${companyId}-t${n}.md`)
  writeFileSync(f, text + "\n")
  return f
}

/** The latest wave whose PROPOSAL lists the school (it may have no ledger yet). */
export function findProposalWave(companyId: string): string | null {
  if (!existsSync(WAVES_DIR)) return null
  const hits = readdirSync(WAVES_DIR)
    .filter((f) => f.endsWith(".proposal.json"))
    .map((f) => JSON.parse(readFileSync(join(WAVES_DIR, f), "utf8")) as Proposal)
    .filter((p) => p.rows.some((r) => r.companyId === companyId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return hits.length ? hits[hits.length - 1].wave : null
}

// ── Instalments + payments (#570) ────────────────────────────────────────────

export const INSTALMENTS_FILE = join(ROOT, "scripts/crm/.data/instalments.json")
export const PAYMENTS_FILE = join(ROOT, "scripts/crm/.data/payments.json")

const readJson = (f: string): unknown => {
  try {
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null
  } catch {
    return null // broken file = no data, never a crash
  }
}

/** Every school's schedule; malformed schools and instalments are skipped. */
export function loadInstalments(): SchoolInstalments[] {
  const doc = readJson(INSTALMENTS_FILE) as { schools?: unknown } | null
  if (!doc || !Array.isArray(doc.schools)) return []
  const out: SchoolInstalments[] = []
  for (const s of doc.schools as Record<string, unknown>[]) {
    if (!s || typeof s.companyId !== "string" || !Array.isArray(s.instalments))
      continue
    const instalments = (s.instalments as Record<string, unknown>[])
      .filter(
        (i) =>
          i &&
          typeof i.due === "string" &&
          typeof i.amount === "number" &&
          Number.isFinite(i.amount)
      )
      .map(
        (i): Instalment => ({
          due: i.due as string,
          amount: i.amount as number,
          paidAt: typeof i.paidAt === "string" ? i.paidAt : null,
        })
      )
    out.push({
      companyId: s.companyId,
      currency: typeof s.currency === "string" ? s.currency : "SAR",
      instalments,
    })
  }
  return out
}

/** Stamp `paidAt` on the school's earliest unpaid instalment. False when the
 * school (or an unpaid instalment) is not in the file — nothing is created. */
export function markInstalmentPaid(companyId: string, paidAt: string): boolean {
  const doc = readJson(INSTALMENTS_FILE) as {
    schools?: { companyId?: string; instalments?: Instalment[] }[]
  } | null
  const school = doc?.schools?.find((s) => s.companyId === companyId)
  const next = (school?.instalments ?? [])
    .filter((i) => !i.paidAt)
    .sort((a, b) => String(a.due).localeCompare(String(b.due)))[0]
  if (!doc || !next) return false
  next.paidAt = paidAt
  writeFileSync(INSTALMENTS_FILE, JSON.stringify(doc, null, 2) + "\n")
  return true
}

export function loadPayments(): Payment[] {
  const doc = readJson(PAYMENTS_FILE) as { payments?: unknown } | null
  if (!doc || !Array.isArray(doc.payments)) return []
  return (doc.payments as Payment[]).filter(
    (p) =>
      p && typeof p.companyId === "string" && typeof p.amount === "number" && typeof p.at === "string"
  )
}

export function appendPayment(p: Payment): void {
  mkdirSync(join(ROOT, "scripts/crm/.data"), { recursive: true })
  writeFileSync(
    PAYMENTS_FILE,
    JSON.stringify({ payments: [...loadPayments(), p] }, null, 2) + "\n"
  )
}
