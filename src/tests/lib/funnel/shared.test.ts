// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { docNames, fillLedger, mergeLedger, parseDocName, stripLedger } from "@/lib/funnel/shared"
import type { LedgerRow, WaveLedger } from "@/lib/funnel/waves"

import {
  defaultDataDir,
  importAll,
  pull,
  push,
  type SyncDeps,
} from "../../../../scripts/funnel/shared-sync"
import { fakeKun } from "./fake-kun"

const T1 = "2030-01-01T08:00:00.000Z"
const T2 = "2030-01-02T08:00:00.000Z"

const row = (id: string, over: Partial<LedgerRow> = {}): LedgerRow => ({
  companyId: id,
  name: `School ${id}`,
  lane: "email",
  seg: "sd-C",
  to: `${id}@example.test`,
  variant: "em-ar@1",
  at: T1,
  status: "sent",
  events: [{ at: T1, kind: "touch", touch: 1 }],
  ...over,
})
const ledger = (rows: LedgerRow[]): WaveLedger => ({ wave: "m1", createdAt: T1, rows })

const made: string[] = []
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

function computer(kun: ReturnType<typeof fakeKun>, machine: string, contacts = new Map()): SyncDeps {
  const dataDir = mkdtempSync(join(tmpdir(), "shared-"))
  made.push(dataDir)
  mkdirSync(join(dataDir, "waves"))
  return { api: kun.api(machine), dataDir, contacts: async () => contacts }
}
const put = (d: SyncDeps, file: string, v: unknown) => writeFileSync(join(d.dataDir, file), JSON.stringify(v))
const get = <T>(d: SyncDeps, file: string): T => JSON.parse(readFileSync(join(d.dataDir, file), "utf8"))

describe("the pure half", () => {
  const full = ledger([
    row("a", {
      messageId: "<m@example.test>",
      events: [
        { at: T1, kind: "touch", touch: 1 },
        { at: T2, kind: "replied", note: "call me on a@example.test", by: "someone" },
      ],
    }),
    row("b", { name: "", to: "", status: "failed" }),
  ])

  it("strip then fill gives the same ledger back", () => {
    const bare = stripLedger(full)
    expect(bare.rows.map((r) => [r.name, r.to])).toEqual([["", ""], ["", ""]])
    expect(JSON.stringify(bare)).not.toContain("call me")
    expect(JSON.stringify(bare)).not.toContain("School")
    expect(fillLedger(bare, new Map(), full)).toEqual(full)
  })

  it("fills from the CRM when there is no local copy, by lane", () => {
    const crm = new Map([["a", { name: "N", email: "e@example.test", mobile: "+100" }]])
    const bare = stripLedger(ledger([row("a"), row("a", { lane: "whatsapp" })]))
    expect(fillLedger(bare, crm, null).rows.map((r) => r.to)).toEqual(["e@example.test", "+100"])
  })

  it("refuses to strip a ledger that still holds an address elsewhere", () => {
    expect(() => stripLedger(ledger([row("a", { seg: "x@y" })]))).toThrow(/"seg"/)
  })

  it("merge keeps what only one side knows, in either order", () => {
    const here = ledger([row("a", { events: [{ at: T1, kind: "touch", touch: 1 }, { at: T2, kind: "replied" }] })])
    const there = ledger([
      row("a", { name: "", to: "", events: [{ at: T1, kind: "touch", touch: 1 }, { at: T2, kind: "bounced" }] }),
      row("b", { events: [{ at: T2, kind: "opted_out" }] }),
    ])
    for (const m of [mergeLedger(here, there), mergeLedger(there, here)]) {
      expect(m.rows.map((r) => r.companyId)).toEqual(["a", "b"])
      expect(m.rows[0].events.map((e) => e.kind).sort()).toEqual(["bounced", "replied", "touch"])
      expect(m.rows[0].to).toBe("a@example.test")
      expect(m.rows[1].events[0].kind).toBe("opted_out")
    }
  })

  it("a sent row is never turned back into a failed or queued one", () => {
    const sent = ledger([row("a")])
    const failed = ledger([row("a", { status: "failed", at: T2 })])
    expect(mergeLedger(sent, failed).rows[0].status).toBe("sent")
    expect(mergeLedger(failed, sent).rows[0].status).toBe("sent")
  })

  it("names the documents, without policy.json or e2e waves", () => {
    const names = docNames(["m1.json", "m1.proposal.json", "policy.json", "policy-email.json", "e2e-1.json"], {
      policy: true,
      state: true,
    })
    expect(names).toEqual(["ledger:m1", "proposal:m1", "policy-email", "state:email-clock"])
    expect(parseDocName("ledger:../x")).toBeNull()
  })
})

describe("sync between two computers", () => {
  it("carries a ledger over without contacts, and brings a reply back", async () => {
    const kun = fakeKun()
    const mac = computer(kun, "mac")
    put(mac, "waves/m1.json", ledger([row("a")]))
    put(mac, "email-checked.json", ["a"])
    expect((await importAll(mac, true)).ok).toBe(true)
    expect(kun.sends.size).toBe(1)
    expect(JSON.stringify([...kun.docs.values()])).not.toContain("example.test")

    const win = computer(kun, "win", new Map([["a", { name: "School a", email: "a@example.test", mobile: "" }]]))
    await win.api.takeLease()
    expect((await pull(win)).ok).toBe(true)
    expect(get<WaveLedger>(win, "waves/m1.json")).toEqual(ledger([row("a")]))
    expect(get(win, "email-checked.json")).toEqual(["a"])
    // Nothing changed: nothing goes up.
    expect(await push(win)).toEqual({ ok: true, changed: [] })

    const answered = ledger([row("a", { events: [{ at: T1, kind: "touch", touch: 1 }, { at: T2, kind: "replied" }] })])
    put(win, "waves/m1.json", answered)
    expect(await push(win)).toEqual({ ok: true, changed: ["ledger:m1"] })
    await win.api.releaseLease()
    await mac.api.takeLease()
    expect((await pull(mac)).ok).toBe(true)
    expect(get<WaveLedger>(mac, "waves/m1.json")).toEqual(answered)
    expect(readdirSync(join(mac.dataDir, "waves"))).toEqual(["m1.json"])
  })

  it("reads the CRM once for a pull of many ledgers", async () => {
    const kun = fakeKun()
    const mac = computer(kun, "mac")
    put(mac, "waves/m1.json", ledger([row("a")]))
    put(mac, "waves/m2.json", { ...ledger([row("b")]), wave: "m2" })
    await importAll(mac, true)
    const contacts = vi.fn(async () => new Map())
    expect((await pull({ ...computer(kun, "win"), contacts })).ok).toBe(true)
    expect(contacts).toHaveBeenCalledTimes(1)
  })

  it("on a stale ledger merges and tries again", async () => {
    const kun = fakeKun()
    const mac = computer(kun, "mac")
    const win = computer(kun, "win")
    put(mac, "waves/m1.json", ledger([row("a")]))
    await mac.api.takeLease()
    await push(mac)
    await mac.api.releaseLease()
    put(win, "waves/m1.json", ledger([row("b")]))
    await win.api.takeLease()
    expect((await push(win)).ok).toBe(true)
    const up = kun.docs.get("ledger:m1")!.value as WaveLedger
    expect(up.rows.map((r) => r.companyId)).toEqual(["a", "b"])
  })

  it("stops, and keeps the local file, when another document changed on both sides", async () => {
    const kun = fakeKun()
    const mac = computer(kun, "mac")
    put(mac, "email-checked.json", ["a"])
    await mac.api.takeLease()
    await push(mac)
    const win = computer(kun, "win")
    await mac.api.releaseLease()
    await win.api.takeLease()
    await pull(win)
    put(win, "email-checked.json", ["a", "w"])
    await push(win)
    put(mac, "email-checked.json", ["a", "m"])
    const out = await pull(mac)
    expect(out.ok).toBe(false)
    expect(!out.ok && out.why).toContain("changed here and on kun")
    expect(get(mac, "email-checked.json")).toEqual(["a", "m"])
  })

  it("import without --apply writes nothing", async () => {
    const kun = fakeKun()
    const mac = computer(kun, "mac")
    put(mac, "waves/m1.json", ledger([row("a")]))
    const out = await importAll(mac, false)
    expect(out.lines).toContain("ledger:m1: would be uploaded")
    expect(kun.sends.size + kun.docs.size).toBe(0)
    expect(readdirSync(mac.dataDir)).toEqual(["waves"])
  })

  it("a test cannot touch the real data folder", async () => {
    const kun = fakeKun()
    const deps = { api: kun.api("mac"), dataDir: defaultDataDir(), contacts: async () => new Map() }
    await expect(pull(deps)).rejects.toThrow("may not touch")
    await expect(push(deps)).rejects.toThrow("may not touch")
    expect(kun.fetcher).not.toHaveBeenCalled()
  })
})
