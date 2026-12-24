/**
 * The email queue a person reads and edits (the Machine app's Queue screen, hogwarts#688).
 *
 *   tsx scripts/funnel/email-queue.ts list
 *   tsx scripts/funnel/email-queue.ts save <brand:id> --subject=<b64> --body=<b64> --by=<login>
 *   tsx scripts/funnel/email-queue.ts hold | release | top <brand:id> --by=<login>
 *   tsx scripts/funnel/email-queue.ts fill [--count=10] --by=<login>   draw Databayt businesses (a person's yes)
 *
 * ONE JSON line on stdout. It never sends. The answer holds names and addresses:
 * it is for the person's own screen, never for a log or for kun.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { checkPolicy } from "@/lib/funnel/cohort"
import { EMAIL_TZ } from "@/lib/funnel/email-clock"
import {
  businessEmail,
  cleanText,
  countDay,
  holdBusiness,
  overrideFor,
  parsePacket,
  safeDrafts,
  saveBusiness,
  screenStatus,
  sendTimes,
  textHash,
  topBusiness,
  withOverride,
  type BusinessRow,
} from "@/lib/funnel/email-queue"
import { buildOutToday } from "@/lib/funnel/out-today"
import { personalOf } from "@/lib/funnel/personal"
import { localClock } from "@/lib/funnel/send-gate"
import { chooseVariant, marketOf, renderVariant, variantStats, videoUrlOf } from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { untouched } from "./databayt-crm"
import { kunApi } from "./kun-api"
import { argv, DECK_URL, emailOf, loadEnv, railOf, toE164 } from "./lib"
import { readConfig, readJson } from "./loop-config"
import { probeGmail } from "./mailbox-probe"
import { buildQueue, type Company } from "./queue"
import { changeBusiness, changeOverrides, loadBusiness, loadOverrides } from "./queue-store"
import * as store from "./store"

const TZ = EMAIL_TZ
const STATE = join(process.env.HOME ?? homedir(), ".claude/state/sales")
const print = console.log.bind(console)

interface Row {
  id: string
  brand: "hogwarts" | "databayt"
  kind: "opener" | "followup"
  name: string
  to: string
  subject: string
  body: string
  status: string
  edited: boolean
  canEdit: boolean
  canHold: boolean
  canTop: boolean
  note: string
  sentAt: string | null
}

const ofBusiness = (r: BusinessRow): Row => {
  const open = r.status === "queued" || r.status === "held"
  return {
    id: `databayt:${r.id}`, brand: "databayt", kind: "opener", name: r.name, to: r.to, subject: r.subject, body: r.body,
    ...screenStatus(r.status, r.note), edited: r.edited, canEdit: open, canHold: open, canTop: open, sentAt: r.sentAt,
  }
}

async function schools() {
  const [email, whatsapp, companies] = await Promise.all([
    readConfig("email"),
    readConfig("whatsapp"),
    twentyClient().all("companies") as Promise<unknown> as Promise<Company[]>,
  ])
  const now = new Date()
  const variants = store.loadVariants()
  const env = store.renderEnv(DECK_URL)
  const media = store.loadMedia()
  const ledgers = store.loadAllLedgers().filter((l) => !l.wave.startsWith("e2e"))
  const overrides = loadOverrides()
  const checked = store.loadChecked()
  const lane = buildOutToday({
    now, tz: TZ, ledgers, proposals: store.loadProposals(), variants, env,
    emailPolicy: checkPolicy(store.loadPolicy("email"), variants, env), checked,
    email: { config: email, status: readJson(join(STATE, "hogwarts/email-clock.json")) },
    whatsapp: { config: whatsapp, status: null },
  }).lanes.find((l) => l.channel === "email")!
  const byId = new Map(companies.map((c) => [c.id, c]))
  const render = (id: string, variantId: string, kind: "opener" | "followup"): Row | null => {
    const v = variants.find((x) => x.id === variantId)
    const c = byId.get(id)
    if (!v || !c) return null
    const sentTo = ledgers.flatMap((l) => l.rows).find((r) => r.companyId === id)
    const m = renderVariant(v, {
      school: c.name ?? "", ...personalOf(c, railOf(c.country, toE164(c.schoolPhone, c.country))),
      deck: DECK_URL, phone: env.phone, video: videoUrlOf(v, media),
    })
    const o = overrideFor(overrides, id, kind === "followup" ? 2 : 1)
    const w = withOverride(m, o)
    return {
      id: `hogwarts:${id}`, brand: "hogwarts", kind, name: c.name ?? "", to: sentTo?.to || emailOf(c.principalContact) || "",
      subject: w.subject ?? "", body: w.text, status: o?.held ? "held" : "queued", edited: !!o?.body,
      canEdit: true, canHold: true, canTop: false, note: "", sentAt: null,
    }
  }
  const next = lane.next.map((n) => render(n.companyId, n.variant, n.kind))
  // Checked schools the next batch will draw from; their order is the draw's own.
  const drawn = new Set([...lane.next.map((n) => n.companyId), ...ledgers.flatMap((l) => l.rows.map((r) => r.companyId))])
  const stats = variantStats(ledgers)
  const later = buildQueue(companies, store.loadHold(), checked)
    .filter((r) => r.lane === "email" && checked.has(r.id) && !drawn.has(r.id))
    .map((r) => render(r.id, chooseVariant(r.id, "email", variants, stats, r.lang, marketOf(r.seg)).id, "opener"))
  const sent = lane.sent.map((s): Row | null => {
    const r = render(s.companyId, s.variant, s.kind)
    return r && { ...r, status: s.status, sentAt: s.at, canEdit: false, canHold: false }
  })
  return { lane, open: [...next, ...later].filter((r) => r !== null), sent: sent.filter((r) => r !== null) }
}

async function list() {
  const now = new Date()
  const [s, config, listed] = await Promise.all([schools(), readConfig("email", "databayt"), kunApi().listSends(new Date(now.getTime() - 48 * 3_600_000))])
  const q = loadBusiness()
  const mine = q.rows.map(ofBusiness)
  const status = readJson<{ why?: string; needsPerson?: boolean }>(join(STATE, "databayt/email-clock.json"))
  const queued = [...mine, ...s.open].filter((r) => r.status === "queued")
  const held = [...mine, ...s.open].filter((r) => r.status === "held")
  const gone = [...mine.filter((r) => r.status !== "queued" && r.status !== "held"), ...s.sent].sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? "")).slice(0, 50)
  const waiting = (b: string) => queued.filter((r) => r.brand === b).length
  return {
    asOf: now.toISOString(),
    day: localClock(now, TZ).date,
    tz: TZ,
    cap: s.lane.cap,
    sentToday: listed.ok ? countDay(sendTimes(listed.data, "all"), now, TZ) : s.lane.sentToday,
    brands: [
      { brand: "databayt", on: config?.on ?? null, waiting: waiting("databayt"), why: status?.why ?? "", needsPerson: status?.needsPerson === true },
      { brand: "hogwarts", on: s.lane.on, waiting: waiting("hogwarts"), why: s.lane.status?.why ?? "", needsPerson: s.lane.status?.needsPerson === true },
    ],
    rows: [...queued, ...held, ...gone],
  }
}

/** The school's row as it stands, and which touch it is. */
async function school(id: string) {
  const r = (await schools()).open.find((x) => x.id === `hogwarts:${id}`)
  if (!r) throw new Error("this email is no longer in the queue")
  return { r, touch: r.kind === "followup" ? 2 : 1 }
}

async function act(verb: string, target: string, by: string) {
  const [brand, id] = target.split(":")
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) throw new Error("not an email of the queue")
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(by)) throw new Error("--by=<login> is required")
  const text = () => cleanText(decode("subject"), decode("body"))
  const now = new Date()
  if (brand === "databayt") {
    const q = await changeBusiness((cur) => {
      if (verb === "save") return saveBusiness(cur, id, text().subject, text().body, by, now)
      if (verb === "top") return topBusiness(cur, id)
      return holdBusiness(cur, id, verb === "hold")
    })
    return { row: ofBusiness(q.rows.find((r) => r.id === id)!) }
  }
  if (brand !== "hogwarts" || verb === "top") throw new Error("schools leave in the order the clock draws them")
  const { r, touch } = await school(id)
  const o = await changeOverrides((cur) => {
    const old = overrideFor(cur, id, touch)
    const next = { ...(old ?? {}), touch, by, at: now.toISOString() }
    return { ...cur, [id]: verb === "save" ? { ...next, ...text() } : { ...next, held: verb === "hold" } }
  })
  const mine = o[id]
  return { row: { ...r, subject: mine.subject ?? r.subject, body: mine.body ?? r.body, edited: !!mine.body, status: mine.held ? "held" : "queued" } }
}

const decode = (name: string) => Buffer.from(argv(name), "base64").toString("utf8")

/** Kigali first: "a software studio in Kigali" is next door only there. */
async function fill(count: number, by: string, city = argv("city", "kigali")) {
  const kun = process.env.KUN_DIR || join(homedir(), "kun")
  const dir = join(kun, "jobs/packets/sales")
  const packet = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => new RegExp(`^\\d{4}-\\d\\d-\\d\\d-${city}\\.md$`).test(f)).sort().at(-1)
  if (!packet) throw new Error(`no packet for ${city}`)
  const leads = Object.values(JSON.parse(readFileSync(join(kun, `jobs/leads/${city}.json`), "utf8")) as Record<string, { name: string; email: string | null; pushedId?: string }>)
  const have = loadBusiness()
  const taken = new Set(have.rows.map((r) => r.to))
  const drafts = safeDrafts(parsePacket(readFileSync(join(dir, packet), "utf8")), taken)
  const alive = await probeGmail(drafts.map((d) => d.to))
  const rows: BusinessRow[] = []
  let dead = 0
  for (const d of drafts) {
    if (rows.length >= count) break
    if (alive.get(d.to) !== true) {
      dead++
      continue
    }
    const cards = leads.filter((l) => l.email?.trim().toLowerCase() === d.to && l.pushedId)
    if (cards.length !== 1 || have.rows.some((r) => r.id === cards[0].pushedId) || !(await untouched(cards[0].pushedId!))) continue
    const t = businessEmail(d)
    rows.push({
      id: cards[0].pushedId!, name: d.name, to: d.to, city, finding: d.finding, ...t, status: "queued", edited: false,
      approved: { by, at: new Date().toISOString(), hash: textHash(t.subject, t.body) }, sentAt: null, note: "",
    })
  }
  await changeBusiness((q) => ({ ...q, rows: [...q.rows, ...rows.filter((r) => !q.rows.some((x) => x.id === r.id))] }))
  return { added: rows.length, checked: drafts.length, noMailbox: dead }
}

async function main() {
  // This script only reads the settings; readConfig keeps a copy unless --dry is set.
  if (!process.argv.includes("--dry")) process.argv.push("--dry")
  loadEnv()
  console.log = (...a: unknown[]) => console.error(...a)
  const [verb = "list", target = ""] = process.argv.slice(2).filter((a) => !a.startsWith("--"))
  if (verb === "list") return list()
  if (verb === "fill") return fill(Math.min(20, Number(argv("count", "10")) || 10), argv("by"))
  if (["save", "hold", "release", "top"].includes(verb)) return act(verb, target, argv("by"))
  throw new Error("usage: list | save | hold | release | top | fill")
}

main().then(
  (r) => {
    print(JSON.stringify({ ok: true, ...r }))
    process.exitCode = 0
  },
  (e) => {
    print(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }))
    process.exitCode = 1
  }
)
