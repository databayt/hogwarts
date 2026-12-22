/**
 * The outreach queue — every reachable, never-messaged SUDANESE school,
 * segmented (Abdout, 2026-12-08: in Sudan and outside it).
 * Shared by tick.ts (the send) and next-wave.ts (the plan), so the plan can
 * never describe a queue the send would not see.
 */
import { personalOf } from "@/lib/funnel/personal"
import { langFor } from "@/lib/funnel/waves"

import { emailOf, isMobile, railOf, toE164 } from "./lib"

export interface Company {
  id: string
  name?: string | null
  stage?: string | null
  tier?: string | null
  country?: string | null
  originCountry?: string | null
  sourceReference?: string | null
  schoolPhone?: string | null
  principalContact?: string | null
  outreachStatus?: string | null
  /** One sentence a person wrote for this school's first message. */
  openingLine?: string | null
}

export interface QueueRow {
  id: string
  name: string
  tier: string
  seg: string
  lane: "whatsapp" | "email"
  to: string // e164 or email
  lang: "ar" | "en"
  country: string
  line: string
}

export const globToRe = (g: string) =>
  new RegExp(
    `^(${g
      .split(",")
      .map((p) =>
        p.trim().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
      )
      .join("|")})$`,
    "i"
  )

/**
 * A name that is scraped debris, not a school's name — it is pasted into the
 * opening line ("أكتب لكم بخصوص {school}"), so a Facebook snippet there reads
 * as a bot. Held back for a human to rename, never sent.
 */
export function isJunkName(name: string): boolean {
  return (
    name.length > 90 ||
    /facebook|https?:|www\.|·|‼|[٠-٩0-9]{1,2}[/‏]+[٠-٩0-9]{1,2}[/‏]+[٠-٩0-9]{2,4}/i.test(name)
  )
}

const SUDAN_NAME = /سودان|خرطوم|[أا]م ?درمان|sudan|khartoum|omdurman/i

/**
 * In Sudan, or a Sudanese school abroad. `originCountry=SD` alone is not proof:
 * the Facebook sweep set it on Egyptian village schools whose name holds «بحري».
 * Abroad it takes the directory of Sudanese schools (`sudafoot:`) or a name
 * that says so.
 */
export function isSudanese(c: Company): boolean {
  if ((c.country ?? "").toUpperCase() === "SD") return true
  return (
    (c.originCountry ?? "").toUpperCase() === "SD" &&
    ((c.sourceReference ?? "").startsWith("sudafoot:") ||
      SUDAN_NAME.test(c.name ?? ""))
  )
}

/** Clubs, flying and driving academies, colleges and people: in the CRM by a keyword, not schools. */
const NOT_A_SCHOOL =
  /طيران|كارا?تي|الدفاع عن النفس|حراسة المرم|براعم|ناشئين|السيارات|حاسوب|العلوم الصحية|للعلوم|البحرية|[أا]ستا[زذ] |جامعة|معهد|college of|technology|flight/i

export const isSchoolName = (name: string): boolean => !NOT_A_SCHOOL.test(name)

/** Arabic letters folded so «الابداع» finds «الإبداع». */
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")

/** A school whose chain is already talking to us (names in .data/hold.json) gets no cold opener. */
export const isHeld = (name: string, hold: readonly string[]): boolean =>
  hold.some((h) => h.trim() !== "" && fold(name).includes(fold(h)))

/** Who a wave may reach at all; the queue and a re-proposed wave share it. */
export const isTarget = (
  c: Company,
  hold: readonly string[] = [],
  checked?: ReadonlySet<string>
): boolean =>
  // A school of another country enters only when a person checked it for email.
  (isSudanese(c) || (!!checked?.has(c.id) && !!emailOf(c.principalContact))) &&
  !isJunkName(c.name ?? "") &&
  isSchoolName(c.name ?? "") &&
  !isHeld(c.name ?? "", hold)

/** Private and international schools buy software; a government school rarely can. */
const PAYS = /خاص|مدارس|عالمي|international|private/i

export function buildQueue(
  rows: Company[],
  hold: readonly string[] = [],
  checked?: ReadonlySet<string>
): QueueRow[] {
  const q: QueueRow[] = []
  // One recipient, one message. Branches of one school share a switchboard
  // or an admissions inbox (measured 2026-09-28: 11 duplicate sends across 10
  // recipients, one number listed on three sections of one complex), and a
  // recipient already messaged under another row must not get a second opener.
  const contacted = new Set<string>()
  for (const c of rows) {
    const stage = (c.stage ?? "").toUpperCase()
    const outreach = (c.outreachStatus ?? "NOT_STARTED").toUpperCase()
    const eligible =
      (stage === "COLD" || stage === "PROSPECT") && outreach === "NOT_STARTED"
    if (!eligible) {
      const e164 = toE164(c.schoolPhone, c.country)
      if (e164) contacted.add(e164)
      const email = emailOf(c.principalContact)
      if (email) contacted.add(email.toLowerCase())
      continue
    }
    const e164 = toE164(c.schoolPhone, c.country)
    const mobile = e164 && isMobile(e164) ? e164 : null
    const email = emailOf(c.principalContact)
    if (!mobile && !email) continue
    if (!isTarget(c, hold, checked)) continue
    const rail = railOf(c.country, e164)
    const tier = (c.tier ?? "C").toUpperCase()
    const seg = `${rail}-${tier}` // v1 key — bands join once student counts exist
    q.push({
      id: c.id,
      name: c.name ?? "(unnamed)",
      tier,
      seg,
      // Email first: a cold WhatsApp message is what got the number restricted
      // twice (hogwarts#643), so a mobile only decides when there is no email.
      lane: email ? "email" : "whatsapp",
      to: email ?? mobile!,
      lang: langFor(c.name ?? "", rail),
      ...personalOf(c, rail),
    })
  }
  // Tier A first, then B; sd rail leads inside a tier (WhatsApp-first market),
  // then the names that say private or international.
  // Among equals the shorter name wins the recipient: "Doha College" over
  // "Doha College West Bay" — the umbrella name suits a shared inbox.
  const rank = (r: QueueRow) =>
    `${{ A: 0, B: 1 }[r.tier] ?? 2}-${r.seg.startsWith("sd") ? 0 : 1}-${PAYS.test(r.name) ? 0 : 1}`
  q.sort(
    (a, b) =>
      rank(a).localeCompare(rank(b)) || a.name.length - b.name.length
  )
  const seen = new Set(contacted)
  return q.filter((r) => {
    const k = r.to.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * The queue of an APPROVED wave: its recipients, whatever Twenty currently
 * says, as long as nobody has answered. `buildQueue` only sees COLD/PROSPECT +
 * NOT_STARTED, which is the first-touch draw; a wave drawn earlier (w1: ten
 * schools flipped to CONTACTED/QUEUED on 2026-10-05, no card ever reached a
 * person) is still owed its opener, so its rows stay eligible while their
 * Twenty state is "before a reply" and their ledger shows no opener yet.
 * `done` = company ids whose touch 1 the ledger already holds.
 */
const OPEN_STAGES = new Set(["COLD", "PROSPECT", "SHORTLISTED", "CONTACTED"])
const OPEN_OUTREACH = new Set(["NOT_STARTED", "QUEUED"])

export function buildApprovedQueue(
  rows: Company[],
  recipients: Set<string>,
  done: Set<string>
): QueueRow[] {
  const q: QueueRow[] = []
  for (const c of rows) {
    if (!recipients.has(c.id) || done.has(c.id)) continue
    const stage = (c.stage ?? "").toUpperCase()
    const outreach = (c.outreachStatus ?? "NOT_STARTED").toUpperCase()
    if (!OPEN_STAGES.has(stage) || !OPEN_OUTREACH.has(outreach)) continue
    const e164 = toE164(c.schoolPhone, c.country)
    const mobile = e164 && isMobile(e164) ? e164 : null
    const email = emailOf(c.principalContact)
    if (!mobile && !email) continue
    if (isJunkName(c.name ?? "")) continue
    const rail = railOf(c.country, e164)
    const tier = (c.tier ?? "C").toUpperCase()
    q.push({
      id: c.id,
      name: c.name ?? "(unnamed)",
      tier,
      seg: `${rail}-${tier}`,
      // Email first: a cold WhatsApp message is what got the number restricted
      // twice (hogwarts#643), so a mobile only decides when there is no email.
      lane: email ? "email" : "whatsapp",
      to: email ?? mobile!,
      lang: langFor(c.name ?? "", rail),
      ...personalOf(c, rail),
    })
  }
  return q
}
