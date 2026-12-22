/**
 * The loop's files, shared through kun so either computer can run it.
 *
 *   tsx scripts/funnel/shared-sync.ts take|release     the runner lease (exit 3: the other computer holds it)
 *   tsx scripts/funnel/shared-sync.ts pull             kun → the local files
 *   tsx scripts/funnel/shared-sync.ts push             the changed local files → kun
 *   tsx scripts/funnel/shared-sync.ts --compare        local against kun (writes nothing)
 *   tsx scripts/funnel/shared-sync.ts --import         first upload: what it would do
 *   tsx scripts/funnel/shared-sync.ts --import --apply  … do it (the engine Mac only)
 *
 * The files are the ones store.ts reads. A ledger is always merged, never
 * replaced. Any other document changed on both sides stops the run: a person picks.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import {
  docNames,
  fillLedger,
  mergeLedger,
  parseDocName,
  stable,
  stripLedger,
  type Contact,
} from "@/lib/funnel/shared"
import type { WaveLedger } from "@/lib/funnel/waves"

import { kunApi, type KunApi, type SendKey } from "./kun-api"
import { emailOf, isMobile, loadEnv, toE164 } from "./lib"

export interface SyncDeps {
  api: KunApi
  /** scripts/crm/.data, or a temporary folder in a test. */
  dataDir: string
  /** The CRM's names and addresses; asked only when a row has no local copy. */
  contacts: () => Promise<ReadonlyMap<string, Contact>>
}

export type SyncResult = { ok: true; changed: string[] } | { ok: false; why: string }

export const defaultDataDir = () => join(process.cwd(), "scripts/crm/.data")

function guard(dataDir: string): void {
  // A test must never rewrite the ledgers the live clock reads.
  if (process.env.VITEST && resolve(dataDir) === resolve(defaultDataDir()))
    throw new Error("a test may not touch the real funnel data")
}

function fileOf(dataDir: string, name: string): string {
  const d = parseDocName(name)
  if (!d) throw new Error(`unknown shared document "${name}"`)
  if (d.kind === "ledger") return join(dataDir, "waves", `${d.wave}.json`)
  if (d.kind === "proposal") return join(dataDir, "waves", `${d.wave}.proposal.json`)
  if (d.kind === "policy-email") return join(dataDir, "waves", "policy-email.json")
  if (d.kind === "checked") return join(dataDir, "email-checked.json")
  if (d.kind === "hold") return join(dataDir, "hold.json")
  return join(dataDir, "funnel-loop", "email-clock.json")
}

const read = (f: string): unknown => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined)

/** Temporary file then rename: the other jobs never see half a ledger. */
function write(f: string, value: unknown): void {
  mkdirSync(dirname(f), { recursive: true })
  const tmp = `${f}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n")
  renameSync(tmp, f)
}

const isLedger = (name: string) => name.startsWith("ledger:")

/** What leaves this computer. */
const outbound = (name: string, v: unknown): unknown => (isLedger(name) ? stripLedger(v as WaveLedger) : v)

function fingerprint(name: string, v: unknown): string {
  let x = outbound(name, v)
  if (isLedger(name)) x = mergeLedger(x as WaveLedger, x as WaveLedger) // same rows, one order
  return createHash("sha256").update(stable(x)).digest("hex")
}

/** What this computer last saw on kun: the `base` of the next PUT. */
type Seen = Record<string, { version: string; hash: string }>
const seenFile = (dataDir: string) => join(dataDir, "funnel-loop", "shared-sync.json")
const loadSeen = (dataDir: string) => (read(seenFile(dataDir)) ?? {}) as Seen

export function localNames(dataDir: string): string[] {
  const waves = join(dataDir, "waves")
  return docNames(existsSync(waves) ? readdirSync(waves) : [], {
    policy: existsSync(fileOf(dataDir, "policy-email")),
    checked: existsSync(fileOf(dataDir, "checked")),
    hold: existsSync(fileOf(dataDir, "hold")),
    state: existsSync(fileOf(dataDir, "state:email-clock")),
  })
}

/** Merge kun's ledger into the local one and write it. */
async function takeLedger(deps: SyncDeps, name: string, remote: WaveLedger): Promise<WaveLedger> {
  const f = fileOf(deps.dataDir, name)
  const have = new Set(((read(f) as WaveLedger | undefined)?.rows ?? []).map((r) => r.companyId))
  const contacts = remote.rows.some((r) => !have.has(r.companyId))
    ? await deps.contacts()
    : new Map<string, Contact>()
  // Read again: the inbox job may have written while the CRM was answering.
  const local = (read(f) as WaveLedger | undefined) ?? null
  const filled = fillLedger(remote, contacts, local)
  const merged = local ? mergeLedger(local, filled) : filled
  if (!local || stable(local) !== stable(merged)) write(f, merged)
  return merged
}

const conflict = (name: string, dataDir: string) =>
  `"${name}" changed here and on kun. Compare them; to keep kun's copy, move ${fileOf(dataDir, name)} away and run again.`

export async function pull(deps: SyncDeps): Promise<SyncResult> {
  guard(deps.dataDir)
  const list = await deps.api.listDocs()
  if (!list.ok) return { ok: false, why: `kun: ${list.error}` }
  const seen = loadSeen(deps.dataDir)
  const changed: string[] = []
  // The CRM is read once a pull, however many ledgers need it: a first pull needs it for all.
  let crm: ReturnType<SyncDeps["contacts"]> | undefined
  const once: SyncDeps = { ...deps, contacts: () => (crm ??= deps.contacts()) }
  for (const { name, version } of list.data) {
    if (!parseDocName(name)) continue
    const f = fileOf(deps.dataDir, name)
    if (seen[name]?.version === version && existsSync(f)) continue
    const got = await deps.api.getDoc(name)
    if (!got.ok) return { ok: false, why: `kun: ${name}: ${got.error}` }
    const theirs = fingerprint(name, got.data.value)
    if (isLedger(name)) await takeLedger(once, name, got.data.value as WaveLedger)
    else {
      const mine = read(f)
      const hash = mine === undefined ? null : fingerprint(name, mine)
      if (hash !== theirs) {
        if (hash !== null && hash !== seen[name]?.hash) return { ok: false, why: conflict(name, deps.dataDir) }
        write(f, got.data.value)
      }
    }
    // The hash is KUN's: a local ledger that has more will not match, and is pushed.
    seen[name] = { version: got.data.version, hash: theirs }
    write(seenFile(deps.dataDir), seen)
    changed.push(name)
  }
  return { ok: true, changed }
}

export async function push(deps: SyncDeps): Promise<SyncResult> {
  guard(deps.dataDir)
  const seen = loadSeen(deps.dataDir)
  const changed: string[] = []
  for (const name of localNames(deps.dataDir)) {
    let value = read(fileOf(deps.dataDir, name))
    let hash = fingerprint(name, value)
    if (seen[name]?.hash === hash) continue
    let put = await deps.api.putDoc(name, outbound(name, value), seen[name]?.version ?? null)
    if (!put.ok && put.error === "stale") {
      const got = await deps.api.getDoc(name)
      if (!got.ok) return { ok: false, why: `kun: ${name}: ${got.error}` }
      if (isLedger(name)) {
        value = await takeLedger(deps, name, got.data.value as WaveLedger)
        hash = fingerprint(name, value)
        put = await deps.api.putDoc(name, outbound(name, value), got.data.version)
      } else if (fingerprint(name, got.data.value) === hash) {
        put = { ok: true, data: { version: got.data.version } }
      } else return { ok: false, why: conflict(name, deps.dataDir) }
    }
    if (!put.ok) return { ok: false, why: `kun: ${name}: ${put.error}` }
    seen[name] = { version: put.data.version, hash }
    write(seenFile(deps.dataDir), seen)
    changed.push(name)
  }
  return { ok: true, changed }
}

/** Every past touch on this computer, once per (school, lane, touch), oldest first. */
export function pastTouches(dataDir: string): (SendKey & { at: string })[] {
  const out = new Map<string, SendKey & { at: string }>()
  for (const name of localNames(dataDir).filter(isLedger)) {
    const l = read(fileOf(dataDir, name)) as WaveLedger
    for (const r of l.rows) {
      // A failed row with a touch was tried: it counts, so no machine tries again.
      const touches = r.events
        .filter((e) => e.kind === "touch" || e.kind === "sent")
        .map((e) => ({ touch: e.touch ?? 1, at: e.at }))
      if (r.status === "sent" && !touches.some((t) => t.touch === 1)) touches.push({ touch: 1, at: r.at })
      for (const t of touches) {
        const row = { companyId: r.companyId, lane: r.lane, touch: t.touch, wave: l.wave, variant: r.variant, at: t.at }
        const key = `${r.companyId}|${r.lane}|${t.touch}`
        const old = out.get(key)
        if (!old || row.at < old.at) out.set(key, row)
      }
    }
  }
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at))
}

/** Counts and ids only: this may end up in a log or an issue. */
export async function compare(deps: SyncDeps): Promise<{ ok: boolean; lines: string[] }> {
  const list = await deps.api.listDocs()
  if (!list.ok) return { ok: false, lines: [`kun: ${list.error}`] }
  const mine = localNames(deps.dataDir)
  const theirs = list.data.map((d) => d.name).filter((n) => parseDocName(n))
  const lines: string[] = []
  for (const name of [...new Set([...mine, ...theirs])].sort()) {
    const here = mine.includes(name) ? read(fileOf(deps.dataDir, name)) : undefined
    let there: unknown
    if (theirs.includes(name)) {
      const got = await deps.api.getDoc(name)
      if (!got.ok) return { ok: false, lines: [...lines, `${name}: kun: ${got.error}`] }
      there = got.data.value
    }
    if (here === undefined) lines.push(`${name}: only on kun`)
    else if (there === undefined) lines.push(`${name}: only here`)
    else if (fingerprint(name, here) === fingerprint(name, there)) lines.push(`${name}: same`)
    else if (!isLedger(name)) lines.push(`${name}: differs`)
    else {
      const a = (here as WaveLedger).rows.map((r) => r.companyId)
      const b = (there as WaveLedger).rows.map((r) => r.companyId)
      const only = (x: string[], y: string[]) => x.filter((id) => !y.includes(id))
      lines.push(
        `${name}: differs (rows here ${a.length}, kun ${b.length}; only here: ${only(a, b).join(" ") || "none"}; only on kun: ${only(b, a).join(" ") || "none"})`
      )
    }
  }
  return { ok: true, lines }
}

/** Sends first: they are what stops a second message. A document kun already has is never overwritten. */
export async function importAll(deps: SyncDeps, apply: boolean): Promise<{ ok: boolean; lines: string[] }> {
  guard(deps.dataDir)
  const lines: string[] = []
  const rows = pastTouches(deps.dataDir)
  lines.push(`${rows.length} past touch(es)${apply ? "" : " would be imported"}`)
  if (apply) {
    let added = 0
    for (let i = 0; i < rows.length; i += 500) {
      const r = await deps.api.importSends(rows.slice(i, i + 500))
      if (!r.ok) return { ok: false, lines: [...lines, `kun: import: ${r.error}`] }
      added += r.data.added
    }
    lines.push(`${added} added (the rest were there already)`)
  }
  const list = await deps.api.listDocs()
  if (!list.ok) return { ok: false, lines: [...lines, `kun: ${list.error}`] }
  const seen = loadSeen(deps.dataDir)
  for (const name of localNames(deps.dataDir)) {
    const value = read(fileOf(deps.dataDir, name))
    const hash = fingerprint(name, value)
    let version: string
    if (list.data.some((d) => d.name === name)) {
      const got = await deps.api.getDoc(name)
      if (!got.ok) return { ok: false, lines: [...lines, `${name}: kun: ${got.error}`] }
      if (fingerprint(name, got.data.value) !== hash) {
        lines.push(`${name}: kun has a different one, left alone`)
        continue
      }
      version = got.data.version
      lines.push(`${name}: already there`)
    } else if (!apply) {
      lines.push(`${name}: would be uploaded`)
      continue
    } else {
      const put = await deps.api.putDoc(name, outbound(name, value), null)
      if (!put.ok) return { ok: false, lines: [...lines, `${name}: kun: ${put.error}`] }
      version = put.data.version
      lines.push(`${name}: uploaded`)
    }
    if (apply) {
      seen[name] = { version, hash }
      write(seenFile(deps.dataDir), seen)
    }
  }
  return { ok: true, lines }
}

async function crmContacts(): Promise<Map<string, Contact>> {
  const { twentyClient } = await import("../crm/twenty-rest")
  const rows = (await twentyClient().all("companies")) as unknown as {
    id: string
    name?: string | null
    country?: string | null
    schoolPhone?: string | null
    principalContact?: string | null
  }[]
  // The same rule as queue.ts, so a filled row reads like a drawn one.
  return new Map(
    rows.map((c) => {
      const e164 = toE164(c.schoolPhone, c.country)
      return [
        c.id,
        {
          name: c.name ?? "(unnamed)",
          email: emailOf(c.principalContact) ?? "",
          mobile: e164 && isMobile(e164) ? e164 : "",
        },
      ]
    })
  )
}

/** Exit codes clock.mjs reads: 0 done, 3 the other computer holds the lease, 1 anything else. */
async function cli(args: string[]): Promise<number> {
  loadEnv()
  const deps: SyncDeps = { api: kunApi(), dataDir: defaultDataDir(), contacts: crmContacts }
  const verb = args[0]
  if (verb === "take" || verb === "release") {
    const r = verb === "take" ? await deps.api.takeLease() : await deps.api.releaseLease()
    if (r.ok) return 0
    console.log(r.error === "held" ? "lease: the other computer holds it" : `lease: ${r.error}`)
    return r.error === "held" ? 3 : 1
  }
  if (verb === "pull" || verb === "push") {
    const r = await (verb === "pull" ? pull(deps) : push(deps))
    console.log(r.ok ? `${verb}: ${r.changed.length} document(s)` : `${verb}: ${r.why}`)
    return r.ok ? 0 : 1
  }
  if (verb === "--compare" || verb === "--import") {
    const apply = args.includes("--apply")
    const r = verb === "--compare" ? await compare(deps) : await importAll(deps, apply)
    for (const l of r.lines) console.log(l)
    if (verb === "--import" && !apply) console.log("nothing written: add --apply")
    return r.ok ? 0 : 1
  }
  console.log("usage: shared-sync.ts take|release|pull|push|--compare|--import [--apply]")
  return 64
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/funnel/shared-sync.ts"))
  cli(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`shared sync: ${e instanceof Error ? e.message : e}`)
      process.exit(1)
    }
  )
