/**
 * Two computers, one outreach department: the pure half (no fs, no network).
 *
 * A ledger goes to kun WITHOUT contacts (no name, address, phone or note); each
 * computer fills them back from its own copy or from the CRM. Merging never
 * loses what only one side knows: a touch, a reply, a bounce, an opt-out.
 */
import type { LedgerEvent, LedgerRow, WaveLedger } from "./waves"

export interface Contact {
  name: string
  email: string
  mobile: string
}

export const WAVE_ID = /^[a-z0-9][a-z0-9._-]{0,39}$/i

/** The only string fields where an "@" is normal (variant ids, message ids). */
const AT_ALLOWED = new Set(["variant", "messageId", "resendId"])

function assertNoContacts(v: unknown, key: string): void {
  if (typeof v === "string") {
    // The value is not printed: it is probably an address.
    if (v.includes("@") && !AT_ALLOWED.has(key))
      throw new Error(`ledger field "${key}" holds an "@": not sent to kun`)
  } else if (Array.isArray(v)) v.forEach((x) => assertNoContacts(x, key))
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) assertNoContacts(x, k)
}

const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/** A field-by-field copy: a field added later stays on this computer until listed here. */
export function stripLedger(l: WaveLedger): WaveLedger {
  const out: WaveLedger = {
    wave: l.wave,
    createdAt: l.createdAt,
    rows: l.rows.map((r) =>
      defined<LedgerRow>({
        companyId: r.companyId,
        name: "",
        lane: r.lane,
        seg: r.seg,
        to: "",
        variant: r.variant,
        at: r.at,
        status: r.status,
        resendId: r.resendId,
        messageId: r.messageId,
        transport: r.transport,
        events: r.events.map((e) =>
          defined<LedgerEvent>({
            at: e.at,
            kind: e.kind,
            touch: e.touch,
            by: e.by,
            messageId: e.messageId,
            transport: e.transport,
          })
        ),
      })
    ),
  }
  assertNoContacts(out, "")
  return out
}

const eventKey = (e: LedgerEvent) => JSON.stringify([e.kind, e.touch ?? null, e.at])

/** name and to: the local copy, else the CRM. Notes: only the local copy has them. */
export function fillLedger(
  ledger: WaveLedger,
  contactsById: ReadonlyMap<string, Contact>,
  localLedger: WaveLedger | null
): WaveLedger {
  const local = new Map((localLedger?.rows ?? []).map((r) => [r.companyId, r]))
  return {
    ...ledger,
    rows: ledger.rows.map((r) => {
      const mine = local.get(r.companyId)
      const crm = contactsById.get(r.companyId)
      const notes = new Map(
        (mine?.events ?? []).filter((e) => e.note !== undefined).map((e) => [eventKey(e), e.note])
      )
      return {
        ...r,
        name: mine ? mine.name : (crm?.name ?? ""),
        to: mine ? mine.to : ((r.lane === "email" ? crm?.email : crm?.mobile) ?? ""),
        events: r.events.map((e) => {
          const note = notes.get(eventKey(e))
          return note === undefined ? e : { ...e, note }
        }),
      }
    }),
  }
}

/** JSON with sorted keys, so the same value always reads the same. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`
  if (v && typeof v === "object")
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`)
      .join(",")}}`
  return JSON.stringify(v) ?? "null"
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** `strong` wins field by field, except where it has nothing to say. */
function overlay<T extends object>(weak: T, strong: T): T {
  const said = Object.entries(strong).filter(([, v]) => v !== undefined && v !== "")
  return { ...weak, ...Object.fromEntries(said) } as T
}

function mergeEvents(a: LedgerEvent[], b: LedgerEvent[]): LedgerEvent[] {
  const by = new Map<string, LedgerEvent>()
  for (const e of [...a, ...b]) {
    const k = eventKey(e)
    const old = by.get(k)
    if (!old) by.set(k, e)
    else {
      const [weak, strong] = [old, e].sort((x, y) => cmp(stable(x), stable(y)))
      by.set(k, overlay(weak, strong))
    }
  }
  return [...by.values()].sort((x, y) => cmp(x.at, y.at) || cmp(eventKey(x), eventKey(y)))
}

const RANK = { failed: 0, queued: 1, sent: 2 } as const

function mergeRows(a: LedgerRow, b: LedgerRow): LedgerRow {
  // The stronger row does not depend on which side it came from.
  const [weak, strong] = [a, b].sort(
    (x, y) => RANK[x.status] - RANK[y.status] || cmp(x.at, y.at) || cmp(stable(x), stable(y))
  )
  return { ...overlay(weak, strong), events: mergeEvents(a.events, b.events) }
}

/** Union of rows and events. Order is fixed, so both computers write the same file. */
export function mergeLedger(local: WaveLedger, remote: WaveLedger): WaveLedger {
  const rows = new Map<string, LedgerRow>()
  for (const r of [...local.rows, ...remote.rows]) {
    const old = rows.get(r.companyId)
    rows.set(r.companyId, old ? mergeRows(old, r) : { ...r, events: mergeEvents(r.events, []) })
  }
  return {
    wave: local.wave,
    createdAt: [local.createdAt, remote.createdAt].sort(cmp)[0],
    rows: [...rows.values()].sort((x, y) => cmp(x.at, y.at) || cmp(x.companyId, y.companyId)),
  }
}

export type DocRef =
  | { kind: "ledger" | "proposal"; wave: string }
  | { kind: "policy-email" | "checked" | "hold" | "state" }

/** A shared document's name back to what it is; null for a name we do not know. */
export function parseDocName(name: string): DocRef | null {
  if (name === "policy-email" || name === "checked" || name === "hold") return { kind: name }
  if (name === "state:email-clock") return { kind: "state" }
  const m = /^(ledger|proposal):(.+)$/.exec(name)
  // e2e waves are tests: they stay on the computer that ran them.
  if (!m || !WAVE_ID.test(m[2]) || m[2].startsWith("e2e")) return null
  return { kind: m[1] as "ledger" | "proposal", wave: m[2] }
}

/**
 * The shared documents this computer holds, from the file names in the waves
 * folder. Ledgers come first, so sends reach kun before anything can stop a push.
 */
export function docNames(
  waveFiles: readonly string[],
  has: { policy?: boolean; checked?: boolean; hold?: boolean; state?: boolean } = {}
): string[] {
  const ledgers: string[] = []
  const proposals: string[] = []
  for (const f of [...waveFiles].sort()) {
    if (!f.endsWith(".json") || /^policy(-email)?\.json$/.test(f)) continue
    if (f.endsWith(".proposal.json")) proposals.push(`proposal:${f.slice(0, -".proposal.json".length)}`)
    else ledgers.push(`ledger:${f.slice(0, -".json".length)}`)
  }
  return [
    ...ledgers,
    ...proposals,
    ...(has.policy ? ["policy-email"] : []),
    ...(has.checked ? ["checked"] : []),
    ...(has.hold ? ["hold"] : []),
    ...(has.state ? ["state:email-clock"] : []),
  ].filter((n) => parseDocName(n))
}
