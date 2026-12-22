/** kun's shared-outreach routes in memory, to the contract. No network. */
import { vi } from "vitest"

import { kunApi } from "../../../../scripts/funnel/kun-api"

export function fakeKun() {
  let lease: string | null = null
  let tick = 0
  const sends = new Map<string, { id: string; status: string; machine: string }>()
  const docs = new Map<string, { version: string; value: unknown }>()
  const state = { down: false }

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  const hasContacts = (v: unknown, key: string): boolean => {
    if (typeof v === "string") return v.includes("@") && !["variant", "messageId", "resendId"].includes(key)
    if (Array.isArray(v)) return v.some((x) => hasContacts(x, key))
    if (v && typeof v === "object") return Object.entries(v).some(([k, x]) => hasContacts(x, k))
    return false
  }

  const handle = async (url: string, init: RequestInit): Promise<Response> => {
    if (state.down) throw new TypeError("fetch failed")
    const u = new URL(url)
    const route = u.pathname.split("/").pop()
    const machine = String((init.headers as Record<string, string>).authorization).slice(7)
    const body = init.body ? JSON.parse(String(init.body)) : {}
    if (route === "runner") {
      if (body.action === "release") {
        if (lease === machine) lease = null
        return json(200, { ok: true })
      }
      if (lease && lease !== machine) return json(409, { error: "held", by: lease })
      lease = machine
      return json(200, { ok: true, until: "later" })
    }
    if (route === "sends") {
      if (body.action === "claim") {
        if (lease !== machine) return json(409, { error: "no_lease" })
        const k = `${body.companyId}|${body.lane}|${body.touch}`
        if (sends.has(k)) return json(409, { error: "claimed", status: sends.get(k)!.status })
        const id = `s${sends.size + 1}`
        sends.set(k, { id, status: "claimed", machine })
        return json(200, { ok: true, id })
      }
      if (body.action === "settle") {
        const row = [...sends.values()].find((r) => r.id === body.id)
        if (!row || row.machine !== machine || row.status !== "claimed") return json(409, { error: "not_claimed" })
        row.status = body.status
        return json(200, { ok: true })
      }
      let added = 0
      for (const r of body.rows) {
        const k = `${r.companyId}|${r.lane}|${r.touch}`
        if (sends.has(k)) continue
        sends.set(k, { id: `i${sends.size + 1}`, status: "sent", machine })
        added++
      }
      return json(200, { ok: true, added })
    }
    const name = u.searchParams.get("name") ?? (body.name as string | undefined)
    if (init.method === "GET") {
      if (!name) return json(200, { docs: [...docs].map(([n, d]) => ({ name: n, version: d.version })) })
      const d = docs.get(name)
      return d ? json(200, { name, ...d }) : json(404, { error: "not_found" })
    }
    const old = docs.get(name!)
    if (lease !== machine && old) return json(409, { error: "no_lease" })
    if ((old?.version ?? null) !== body.base) return json(409, { error: "stale", version: old?.version })
    if (name!.startsWith("ledger:")) {
      const rows = (body.value as { rows: { name: string; to: string }[] }).rows
      if (rows.some((r) => r.name || r.to) || hasContacts(body.value, "")) return json(400, { error: "contacts" })
    }
    const version = `v${++tick}`
    docs.set(name!, { version, value: body.value })
    return json(200, { ok: true, version })
  }

  const fetcher = vi.fn(handle)
  const api = (machine: string) =>
    kunApi({ fetch: fetcher as unknown as typeof fetch, env: { KUN_API: "http://kun.test" }, token: () => machine })

  return { api, fetcher, sends, docs, state, holder: () => lease }
}
