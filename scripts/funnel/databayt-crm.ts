/** The Databayt workspace's website leads: read one card, move one card. The key stays in the Keychain. */
import { execFileSync } from "node:child_process"

const API = (process.env.TWENTY_API_URL_DATABAYT || "https://crm-api.databayt.org").replace(/\/+$/, "")
let key = ""
function apiKey(): string {
  key ||=
    process.env.TWENTY_API_KEY_DATABAYT?.trim() ||
    execFileSync("/usr/bin/security", ["find-generic-password", "-s", "databayt-twenty", "-a", "databayt", "-w"], { encoding: "utf8" }).trim()
  return key
}

async function call<T>(method: "GET" | "PATCH", id: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}/rest/websiteLeads/${encodeURIComponent(id)}`, {
    method,
    headers: { authorization: `Bearer ${apiKey()}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`the Databayt CRM answered ${res.status}`)
  return (await res.json()) as T
}

/** True while nobody has written to this business: a card a person moved is theirs. */
export async function untouched(id: string): Promise<boolean> {
  const r = await call<{ data?: { websiteLead?: { stage?: string | null; touchNumber?: number | null } } }>("GET", id)
  const c = r.data?.websiteLead
  return !!c && ["AUDITED", "QUALIFIED"].includes(c.stage ?? "") && !(c.touchNumber ?? 0)
}

export const markContacted = (id: string, at: string) => call("PATCH", id, { stage: "CONTACTED", touchNumber: 1, lastTouchAt: at })
