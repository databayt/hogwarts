/**
 * kun's shared-outreach routes: /api/machine/sales/*.
 *
 * Nothing here throws. A network error, a timeout or an answer of the wrong
 * shape is a refusal, so no caller can read silence as "go on".
 */
import { execFileSync } from "node:child_process"

export type Lane = "email" | "whatsapp"

export interface SendKey {
  companyId: string
  lane: Lane
  touch: number
  wave: string
  variant: string
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number }

export interface ApiDeps {
  fetch?: typeof fetch
  env?: Record<string, string | undefined>
  /** Read once per call, so a test or a .env loaded late is seen. */
  token?: () => string
}

/** The same order as loop-config.ts: the environment, then the Mac's Keychain. */
export function machineToken(env: Record<string, string | undefined> = process.env): string {
  const set = (env.KUN_MACHINE_TOKEN ?? "").trim()
  if (set) return set
  if (process.platform !== "darwin") return ""
  try {
    return execFileSync(
      "/usr/bin/security",
      ["find-generic-password", "-s", "org.databayt.kun.machine", "-a", `${env.KUN_LOGIN || "abdout"}/KUN_MACHINE_TOKEN`, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
  } catch {
    return ""
  }
}

const TIMEOUT_MS = 20_000

type Body = Record<string, unknown>
const isObj = (v: unknown): v is Body => !!v && typeof v === "object" && !Array.isArray(v)

export function kunApi(deps: ApiDeps = {}) {
  const env = deps.env ?? process.env

  async function call<T>(
    method: "GET" | "POST" | "PUT",
    path: string,
    body: unknown,
    read: (b: Body) => T | null
  ): Promise<Result<T>> {
    try {
      const token = (deps.token ?? (() => machineToken(env)))()
      if (!token) return { ok: false, error: "no machine token" }
      const res = await (deps.fetch ?? fetch)(`${env.KUN_API || "https://kun.databayt.org"}/api/machine/sales/${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const json: unknown = await res.json().catch(() => null)
      if (res.status !== 200)
        return {
          ok: false,
          status: res.status,
          error: isObj(json) && typeof json.error === "string" ? json.error : `http ${res.status}`,
        }
      const data = isObj(json) ? read(json) : null
      return data === null ? { ok: false, status: 200, error: "unexpected answer" } : { ok: true, data }
    } catch (e) {
      return { ok: false, error: `unreachable: ${e instanceof Error ? e.message : e}` }
    }
  }

  const done = (b: Body) => (b.ok === true ? true : null)
  const str = (v: unknown): v is string => typeof v === "string" && v !== ""

  return {
    takeLease: () =>
      call("POST", "runner", { action: "take" }, (b) => (b.ok === true && str(b.until) ? { until: b.until } : null)),
    releaseLease: () => call("POST", "runner", { action: "release" }, done),
    claim: (k: SendKey) =>
      call("POST", "sends", { action: "claim", ...k }, (b) => (b.ok === true && str(b.id) ? { id: b.id } : null)),
    settle: (id: string, status: "sent" | "failed", note?: string) =>
      call("POST", "sends", { action: "settle", id, status, note }, done),
    importSends: (rows: (SendKey & { at: string })[]) =>
      call("POST", "sends", { action: "import", rows }, (b) =>
        b.ok === true && typeof b.added === "number" ? { added: b.added } : null
      ),
    /** Every brand's claims since `since`, newest first. */
    listSends: (since: Date) =>
      call("GET", `sends?since=${encodeURIComponent(since.toISOString())}`, undefined, (b) =>
        Array.isArray(b.sends) && b.sends.every((s) => isObj(s) && str(s.wave) && str(s.lane) && str(s.claimedAt))
          ? (b.sends as { wave: string; lane: string; claimedAt: string }[])
          : null
      ),
    listDocs: () =>
      call("GET", "shared", undefined, (b) =>
        Array.isArray(b.docs) && b.docs.every((d) => isObj(d) && str(d.name) && str(d.version))
          ? (b.docs as { name: string; version: string }[])
          : null
      ),
    getDoc: (name: string) =>
      call("GET", `shared?name=${encodeURIComponent(name)}`, undefined, (b) =>
        b.name === name && str(b.version) && b.value !== undefined && b.value !== null
          ? { version: b.version, value: b.value }
          : null
      ),
    putDoc: (name: string, value: unknown, base: string | null) =>
      call("PUT", "shared", { name, value, base }, (b) =>
        b.ok === true && str(b.version) ? { version: b.version } : null
      ),
  }
}

export type KunApi = ReturnType<typeof kunApi>
