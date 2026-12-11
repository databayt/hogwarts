/**
 * Google Places enrichment for the Sudanese target schools that have no phone
 * (hogwarts#606). Stays inside Google's free 1,000 Place Details a month, with a
 * HARD cap in code (src/lib/crm/places.ts: DETAILS_CAP = 950).
 *
 *   per school:  Text Search (Pro mask, location-biased)  → pure match, reject on doubt
 *                → ONE Place Details (Enterprise mask)     → ledger
 *   --apply:     ledger → Twenty (schoolPhone, domainName, google* fields)
 *
 * Who: isTarget schools with no phone and no email, MAP_ONLY first, then FB_PAGE,
 * best fit score first inside a lane. WEBSITE-lane schools are not ours (fetch their site).
 *
 * The cap, and why it is not a flag:
 *   - scripts/crm/.data/places/<YYYY-MM>.jsonl is the ledger; Details calls are counted
 *     from it and RE-READ from disk before every call, so two runs cannot both pass.
 *   - A "details" line is written BEFORE the call, so a crash cannot hide a billed call.
 *   - A school already in the ledger (any month) is never looked up again.
 *   - Text Search with displayName/formattedAddress is the Pro SKU, not the free
 *     IDs-only one: it has its own 5,000/month free allowance, capped here at 4,500.
 *
 * Twenty is written ONLY with --apply, and a person's edit wins: a non-empty
 * schoolPhone is never overwritten, and a phone another school already holds is skipped
 * (branches of one school share a switchboard). WhatsApp is not a Twenty field; the
 * ledger notes `whatsapp:true` for mobiles, and the funnel queue re-derives it.
 *
 * Key: env GOOGLE_PLACES_API_KEY, else Keychain item hogwarts-GOOGLE_PLACES_API_KEY
 * (account hogwarts). No key = a dry run that prints the plan and exits 0.
 *
 *   npx tsx scripts/crm/places-enrich.ts --limit=5            # plan (+ lookups if a key exists)
 *   npx tsx scripts/crm/places-enrich.ts --limit=5 --plan     # plan only, never calls Google
 *   npx tsx scripts/crm/places-enrich.ts --limit=50 --apply   # lookups, then write to Twenty
 *   npx tsx scripts/crm/places-enrich.ts --apply --limit=0    # only write what the ledger holds
 *
 * Before the first --apply: `npx tsx scripts/crm/seed-funnel-fields.ts --apply`
 * (creates the google* fields).
 */
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import {
  DETAILS_CAP,
  DETAILS_MASK,
  LANE_RANK,
  SEARCH_CAP,
  SEARCH_MASK,
  capCheck,
  classifyPhone,
  countKind,
  gapLane,
  languageFor,
  lookedUp,
  matchCandidate,
  monthKey,
  type Candidate,
  type LedgerKind,
  type LedgerLine,
} from "@/lib/crm/places"
import { fitScores, type FitCompany } from "../funnel/fit"
import { argv, flag, loadEnv } from "../funnel/lib"
import { isTarget } from "../funnel/queue"
import { loadHold } from "../funnel/store"
import { normalizePhone } from "./normalize-contacts"
import { twentyClient } from "./twenty-rest"

loadEnv()

const DIR = join("scripts", "crm", ".data", "places")
const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
const DETAILS_URL = "https://places.googleapis.com/v1/places"
const DELAY_MS = 150

interface Company extends FitCompany {
  principalContact?: string | null
  domainName?: { primaryLinkUrl?: string | null; primaryLinkLabel?: string | null } | null
  address?: {
    addressCity?: string | null
    addressState?: string | null
    addressLat?: number | null
    addressLng?: number | null
  } | null
}

// ── Ledger ───────────────────────────────────────────────────────────────────

const ledgerPath = (m: string): string => join(DIR, `${m}.jsonl`)

function readLedger(path: string): LedgerLine[] {
  if (!existsSync(path)) return []
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as LedgerLine)
}

const readAll = (): LedgerLine[] =>
  existsSync(DIR)
    ? readdirSync(DIR)
        .filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f))
        .sort()
        .flatMap((f) => readLedger(join(DIR, f)))
    : []

function log(kind: LedgerKind, companyId: string, extra: Record<string, unknown> = {}): void {
  mkdirSync(DIR, { recursive: true })
  const line: LedgerLine = { at: new Date().toISOString(), kind, companyId, ...extra }
  appendFileSync(ledgerPath(monthKey()), `${JSON.stringify(line)}\n`)
}

// ── Key ──────────────────────────────────────────────────────────────────────

function placesKey(): string {
  const fromEnv = (process.env.GOOGLE_PLACES_API_KEY ?? "").trim()
  if (fromEnv) return fromEnv
  if (process.platform !== "darwin") return ""
  try {
    return execFileSync(
      "security",
      ["find-generic-password", "-s", "hogwarts-GOOGLE_PLACES_API_KEY", "-a", "hogwarts", "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
  } catch {
    return ""
  }
}

// ── Google ───────────────────────────────────────────────────────────────────

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface PlaceErr {
  error?: { status?: string; message?: string }
}

async function searchText(key: string, c: Company): Promise<Candidate[]> {
  const city = (c.address?.addressCity ?? "").trim()
  const lat = c.address?.addressLat
  const lng = c.address?.addressLng
  const body: Record<string, unknown> = {
    textQuery: city && !(c.name ?? "").includes(city) ? `${c.name}, ${city}` : c.name,
    maxResultCount: 3,
    languageCode: languageFor(c.name ?? ""),
  }
  if ((c.country ?? "").length === 2) body.regionCode = (c.country ?? "").toUpperCase()
  if (lat != null && lng != null)
    body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 20_000 } }

  const res = await fetch(SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": SEARCH_MASK,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  const json = (await res.json()) as PlaceErr & {
    places?: { id?: string; displayName?: { text?: string }; formattedAddress?: string; types?: string[] }[]
  }
  if (json.error) throw new Error(`${json.error.status}: ${json.error.message}`)
  return (json.places ?? [])
    .filter((p) => p.id)
    .map((p) => ({
      id: p.id!,
      name: p.displayName?.text ?? "",
      address: p.formattedAddress ?? "",
      types: p.types ?? [],
    }))
}

interface Details {
  nationalPhoneNumber?: string
  internationalPhoneNumber?: string
  websiteUri?: string
  rating?: number
  userRatingCount?: number
  googleMapsUri?: string
  businessStatus?: string
}

async function placeDetails(key: string, placeId: string): Promise<Details> {
  const res = await fetch(`${DETAILS_URL}/${encodeURIComponent(placeId)}`, {
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAILS_MASK },
    signal: AbortSignal.timeout(30_000),
  })
  const json = (await res.json()) as Details & PlaceErr
  if (json.error) throw new Error(`${json.error.status}: ${json.error.message}`)
  return json
}

const isFatal = (e: unknown): boolean =>
  /PERMISSION_DENIED|API_KEY|BLOCKED|RESOURCE_EXHAUSTED|UNAUTHENTICATED/i.test(String(e))

// ── Plan ─────────────────────────────────────────────────────────────────────

function plan(rows: Company[], hold: string[], done: Set<string>): Company[] {
  const scores = fitScores(rows, hold)
  return rows
    .filter(
      (c) =>
        isTarget(c, hold) &&
        !done.has(c.id) &&
        LANE_RANK[gapLane(c)] !== undefined
    )
    .sort(
      (a, b) =>
        LANE_RANK[gapLane(a)]! - LANE_RANK[gapLane(b)]! ||
        (scores.get(b.id)?.score ?? 0) - (scores.get(a.id)?.score ?? 0)
    )
}

// ── Write to Twenty ──────────────────────────────────────────────────────────

interface Accepted {
  companyId: string
  name: string
  country: string
  placeId: string
  phone: { e164: string; reach: string; whatsapp: boolean } | null
  website: string | null
  rating: number | null
  reviews: number | null
  mapsUrl: string | null
  businessStatus: string | null
  at: string
}

function acceptedFromLedger(all: LedgerLine[]): Accepted[] {
  const applied = new Set(all.filter((l) => l.kind === "applied").map((l) => l.companyId))
  return all
    .filter((l) => l.kind === "result" && l.accepted === true && !applied.has(l.companyId))
    .map((l) => l as unknown as Accepted & LedgerLine)
}

const digitsKey = (e164: string): string => e164.replace(/\D/g, "")

async function apply(rows: Company[], pending: Accepted[], dry: boolean): Promise<void> {
  const { rest } = twentyClient()
  const byId = new Map(rows.map((c) => [c.id, c]))
  // A phone another school already holds is a shared switchboard, not new reach.
  const held = new Map<string, string>()
  for (const c of rows) {
    const e = c.schoolPhone ? normalizePhone(c.schoolPhone, (c.country ?? "").toUpperCase()).e164 : null
    if (e) held.set(digitsKey(e), c.id)
  }

  console.log(`\n── ${dry ? "would write" : "writing"} ${pending.length} result(s) to Twenty ──`)
  let wrote = 0
  for (const a of pending) {
    const c = byId.get(a.companyId)
    if (!c) {
      console.log(`  ✗ ${a.name}: no longer in Twenty`)
      continue
    }
    const closed = a.businessStatus === "CLOSED_PERMANENTLY"
    const patch: Record<string, unknown> = {
      googlePlaceId: a.placeId,
      googleCheckedAt: a.at,
    }
    if (a.rating != null) patch.googleRating = a.rating
    if (a.reviews != null) patch.googleReviews = a.reviews
    if (a.mapsUrl) patch.googleMapsUrl = a.mapsUrl

    const notes: string[] = []
    if (closed) notes.push("permanently closed on Google — contact details withheld")
    if (!closed && a.phone) {
      if ((c.schoolPhone ?? "").trim()) notes.push("phone kept (a person's value wins)")
      else if (held.has(digitsKey(a.phone.e164)) && held.get(digitsKey(a.phone.e164)) !== c.id)
        notes.push("phone shared with another school — not set")
      else {
        patch.schoolPhone = a.phone.e164
        held.set(digitsKey(a.phone.e164), c.id)
        notes.push(`phone ${a.phone.e164} ${a.phone.reach}`)
      }
    }
    if (!closed && a.website && !(c.domainName?.primaryLinkUrl ?? "").trim())
      patch.domainName = { primaryLinkUrl: a.website, primaryLinkLabel: "" }

    console.log(`  ${(a.name ?? "").slice(0, 46).padEnd(46)} ${notes.join("; ") || "ids + rating only"}`)
    if (dry) continue
    try {
      try {
        await rest("PATCH", `companies/${c.id}`, patch)
      } catch (e) {
        // domainName is UNIQUE in this workspace; a school group shares one site.
        if (/duplicate entry/i.test(String(e)) && patch.domainName) {
          delete patch.domainName
          await rest("PATCH", `companies/${c.id}`, patch)
        } else throw e
      }
      log("applied", c.id, { fields: Object.keys(patch) })
      wrote++
    } catch (e) {
      console.error(`  ! ${a.name}: ${e instanceof Error ? e.message : e}`)
    }
  }
  if (!dry) console.log(`  wrote ${wrote}/${pending.length}`)
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const limitArg = argv("limit", "")
  const limit = limitArg === "" ? 0 : Number(limitArg)
  const APPLY = flag("apply")
  const PLAN_ONLY = flag("plan")
  const key = placesKey()

  const { all } = twentyClient()
  console.log("Reading companies from Twenty …")
  const rows = (await all("companies")) as unknown as Company[]
  const hold = loadHold()

  const ledger = readAll()
  const month = monthKey()
  const monthLines = readLedger(ledgerPath(month))
  const detailsUsed = countKind(monthLines, "details")
  const searchesUsed = countKind(monthLines, "search")
  const queue = plan(rows, hold, lookedUp(ledger))

  const lanes = (l: string): number => queue.filter((c) => gapLane(c) === l).length
  const verdict = capCheck({ detailsThisMonth: detailsUsed, detailsThisRun: 0, limit })
  const monthLeft = capCheck({ detailsThisMonth: detailsUsed, detailsThisRun: 0 }).left
  const takes = limit > 0 ? Math.min(limit, queue.length) : queue.length
  const covered = Math.min(takes, verdict.left)

  console.log(`\n═══ Places enrichment plan — ${month} ═══`)
  console.log(`  target schools with no phone/email, not yet looked up: ${queue.length}`)
  console.log(`    MAP_ONLY ${lanes("MAP_ONLY")} · FB_PAGE ${lanes("FB_PAGE")}  (MAP_ONLY goes first)`)
  console.log(`  Place Details this month: ${detailsUsed}/${DETAILS_CAP}  → ${monthLeft} left under the cap`)
  console.log(`  Text Searches this month: ${searchesUsed}/${SEARCH_CAP}`)
  console.log(`  this run: --limit=${limit || "none"} → up to ${covered} Details call(s)`)
  console.log(`  at the cap, the whole queue takes ${Math.ceil(queue.length / DETAILS_CAP)} month(s) of free quota`)
  console.log(`  already in ledgers: ${lookedUp(ledger).size} school(s) (never repeated)\n`)
  for (const c of queue.slice(0, Math.min(takes, 15)))
    console.log(`    ${gapLane(c).padEnd(8)} ${(c.country ?? "").padEnd(3)} ${(c.name ?? "").slice(0, 60)}`)
  if (takes > 15) console.log(`    … and ${takes - 15} more`)

  if (!key) {
    console.log(
      "\n  No GOOGLE_PLACES_API_KEY (env or Keychain hogwarts-GOOGLE_PLACES_API_KEY): plan only, nothing called.\n"
    )
    if (APPLY) await apply(rows, acceptedFromLedger(ledger), true)
    return
  }
  if (PLAN_ONLY) {
    console.log("\n  --plan: nothing called.\n")
    if (APPLY) await apply(rows, acceptedFromLedger(ledger), true)
    return
  }

  // ── Lookups ────────────────────────────────────────────────────────────────
  let detailsRun = 0
  let accepted = 0
  let rejected = 0
  let stop = ""
  console.log("")
  for (const c of queue) {
    if (limit > 0 && detailsRun >= limit) break
    // Re-read the ledger from disk before EVERY Details call: the cap is the file, not a counter.
    const now = readLedger(ledgerPath(monthKey()))
    const v = capCheck({ detailsThisMonth: countKind(now, "details"), detailsThisRun: detailsRun, limit })
    if (!v.allowed) {
      stop = `Details cap reached (${v.why})`
      break
    }
    if (countKind(now, "search") >= SEARCH_CAP) {
      stop = `Text Search cap reached (${SEARCH_CAP})`
      break
    }

    try {
      log("search", c.id, { name: c.name })
      const candidates = await searchText(key, c)
      const d = matchCandidate({ name: c.name ?? "", country: (c.country ?? "").toUpperCase() }, candidates)
      if (!d.accept) {
        log("reject", c.id, { name: c.name, reason: d.reason, similarity: d.similarity, candidates: candidates.map((x) => x.name) })
        rejected++
        console.log(`  ✗ ${(c.name ?? "").slice(0, 44).padEnd(44)} ${d.reason}`)
        await sleep(DELAY_MS)
        continue
      }

      // The one billable call. Logged BEFORE it is made.
      log("details", c.id, { name: c.name, placeId: d.candidate.id })
      detailsRun++
      const det = await placeDetails(key, d.candidate.id)
      const phone = classifyPhone(det, (c.country ?? "").toUpperCase(), normalizePhone)
      log("result", c.id, {
        accepted: true,
        companyId: c.id,
        name: c.name,
        country: (c.country ?? "").toUpperCase(),
        placeId: d.candidate.id,
        matchedName: d.candidate.name,
        similarity: d.similarity,
        phone,
        website: det.websiteUri ?? null,
        rating: det.rating ?? null,
        reviews: det.userRatingCount ?? null,
        mapsUrl: det.googleMapsUri ?? null,
        businessStatus: det.businessStatus ?? null,
      })
      accepted++
      console.log(
        `  ✓ ${(c.name ?? "").slice(0, 44).padEnd(44)} ${phone ? `${phone.e164} ${phone.reach}` : "no phone"}${det.websiteUri ? " · web" : ""}${det.userRatingCount ? ` · ${det.userRatingCount} reviews` : ""}`
      )
    } catch (e) {
      console.error(`  ! ${c.name}: ${e instanceof Error ? e.message : e}`)
      if (isFatal(e)) {
        stop = "Google refused the key — check that Places API (New) is enabled for it"
        break
      }
    }
    await sleep(DELAY_MS)
  }

  const after = readLedger(ledgerPath(monthKey()))
  console.log(
    `\n  ${accepted} matched · ${rejected} rejected · Details this month ${countKind(after, "details")}/${DETAILS_CAP}` +
      (stop ? ` · stopped: ${stop}` : "")
  )

  if (APPLY) await apply(rows, acceptedFromLedger(readAll()), false)
  else console.log("  Lookups are in the ledger; Twenty is untouched. --apply writes them.\n")
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
