// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Best-effort Twenty writes for the sales line (the shape of src/lib/billing/crm.ts):
 * Postgres is the truth for the chat, Twenty only mirrors the stage. Never throws,
 * never blocks a reply; a no-op while TWENTY_API_URL / TWENTY_API_KEY are unset.
 *
 * Twenty fields written (another task seeds them): company `studentCount`,
 * `currentSystem`, `decisionMaker`, `qualifyScore`; plus the existing `stage` and
 * `outreachStatus`.
 */
export const BEFORE_WARM = new Set([
  "COLD",
  "PROSPECT",
  "SHORTLISTED",
  "CONTACTED",
])
export const BEFORE_DISCOVERY = new Set([...BEFORE_WARM, "WARM"])

const conf = () => {
  const base = process.env.TWENTY_API_URL?.trim().replace(/\/$/, "")
  const key = process.env.TWENTY_API_KEY?.trim()
  return base && key ? { base, key } : null
}

async function call(
  method: "GET" | "PATCH",
  id: string,
  body?: unknown
): Promise<{ ok: boolean; json?: unknown }> {
  const c = conf()
  if (!c) return { ok: false }
  try {
    const res = await fetch(
      `${c.base}/rest/companies/${encodeURIComponent(id)}`,
      {
        method,
        headers: {
          authorization: `Bearer ${c.key}`,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8000),
      }
    )
    return { ok: res.ok, json: await res.json().catch(() => undefined) }
  } catch {
    return { ok: false }
  }
}

export const patchCompany = (id: string, body: Record<string, unknown>) =>
  call("PATCH", id, body)

export async function companyStage(id: string): Promise<string | null> {
  const r = await call("GET", id)
  const c = r.json as { data?: { company?: { stage?: string } } } | undefined
  return c?.data?.company?.stage ?? null
}

/**
 * The first reply: stage WARM ALONE, then outreachStatus REPLIED — the WARM
 * applier (src/lib/funnel/apply-inbox.ts) ignores a stage change that arrives
 * with an outreachStatus change as the workflow's own echo (see
 * scripts/funnel/inbox.ts). Only from a stage before WARM.
 */
export async function markReplied(companyId: string): Promise<boolean> {
  const stage = await companyStage(companyId)
  if (!stage || !BEFORE_WARM.has(stage)) return false
  await patchCompany(companyId, { stage: "WARM" })
  await patchCompany(companyId, { outreachStatus: "REPLIED" })
  return true
}

export const markOptedOut = (companyId: string) =>
  patchCompany(companyId, { outreachStatus: "OPTED_OUT" })

/** Twenty's `studentCountBand` SELECT (scripts/crm/funnel-schema.ts). */
export function studentBand(n: number): "MICRO" | "SMALL" | "MID" | "LARGE" {
  if (n < 100) return "MICRO"
  if (n < 300) return "SMALL"
  if (n < 1000) return "MID"
  return "LARGE"
}

/** The agent's free-text answer → Twenty's `currentSystem` SELECT option. */
export function systemOption(
  v: string
): "NONE" | "PAPER" | "EXCEL" | "COMPETITOR" | "UNKNOWN" {
  const t = v.trim().toLowerCase()
  if (!t) return "UNKNOWN"
  if (/^(none|nothing|لا شيء|لا يوجد)$/.test(t)) return "NONE"
  if (/^paper$|ورق|دفتر|دفاتر/.test(t)) return "PAPER"
  if (/^excel$|اكسل|إكسل|sheet/.test(t)) return "EXCEL"
  return "COMPETITOR"
}

/** Qualification answers, then DISCOVERY (alone) once all three are in and the school is not past it. */
export async function mirrorQualify(
  companyId: string,
  q: {
    studentCount?: number
    currentSystem?: string
    decisionMaker?: string
    qualifyScore?: number
  },
  complete: boolean
): Promise<void> {
  const body: Record<string, unknown> = {}
  if (q.studentCount != null) body.studentCount = q.studentCount
  if (q.studentCount != null) body.studentCountBand = studentBand(q.studentCount)
  if (q.currentSystem) {
    // `currentSystem` is a SELECT in Twenty: a free-text value would fail the
    // whole PATCH. The named product (if any) goes to the TEXT field beside it.
    body.currentSystem = systemOption(q.currentSystem)
    if (body.currentSystem === "COMPETITOR")
      body.currentSystemName = q.currentSystem.slice(0, 120)
  }
  if (q.decisionMaker) body.decisionMaker = q.decisionMaker
  if (q.qualifyScore != null) body.qualifyScore = q.qualifyScore
  if (Object.keys(body).length) await patchCompany(companyId, body)
  if (complete) {
    const stage = await companyStage(companyId)
    if (stage && BEFORE_DISCOVERY.has(stage))
      await patchCompany(companyId, { stage: "DISCOVERY" })
  }
}
